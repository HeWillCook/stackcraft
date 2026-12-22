import type {Lesson} from './curriculum';
export const BASE=0xbffff100, WIN=0x080491d6, POP=0x08049210, BADGE=0x08049220, NORMAL=0x08049080;
export const hex=(n:number)=>'0x'+(n>>>0).toString(16).padStart(8,'0');
export const byteHex=(n:number)=>n.toString(16).padStart(2,'0');
export type Frame={memory:number[]; touched:number[]; overflow:number[]; read:number[]; esp:number; ebp:number; eip:number; eax:number; message:string; line:number};
export type Run={frames:Frame[]; success:boolean; safe:boolean; title:string; detail:string; output:string; capacity:number; returnOffset:number; canary:boolean; nx:boolean; repaired:boolean; required?:number; allocated?:number};
export function parsePayload(s:string):number[]{
 const bytes:number[]=[];
 for(let i=0;i<s.length;i++){
  if(s[i]==='\\'){
   if(s[i+1]==='x'){const h=s.slice(i+2,i+4);if(!/^[\da-f]{2}$/i.test(h))throw Error('Use exactly two hex digits after \\x, for example \\x41.');bytes.push(parseInt(h,16));i+=3;}
   else if(s[i+1]==='\\'){bytes.push(92);i++;}
   else if(s[i+1]==='n'){bytes.push(10);i++;}
   else if(s[i+1]==='0'){bytes.push(0);i++;}
   else throw Error('Supported escapes: \\xHH, \\0, \\n and \\\\.');
  } else {const n=s.charCodeAt(i);if(n>127)throw Error('Use ASCII characters or explicit \\xHH bytes.');bytes.push(n);}
 }
 if(bytes.length>64)throw Error('This teaching frame accepts at most 64 input bytes.');return bytes;
}
const clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'');
export function compile(lesson:Lesson,source:string){
 const capacity=Number(clean(source).match(/charname\[(\d+)\]/)?.[1]||16);
 if(capacity<8||capacity>32)throw Error('Supported name buffer capacities are 8–32 bytes.');
 const normalize=(s:string)=>clean(s).replace(/charname\[\d+\]/,'charname[CAP]');
 const c=normalize(source), repaired=c===normalize(lesson.fixed);
 if(!repaired&&c!==normalize(lesson.source))throw Error('Unsupported C edit. This is a template-based C model, not a compiler. You can change name[16] to 8–32, or apply the repair template (including its bound check). Restore the original to start again.');
 return {capacity,repaired};
}
const word=(m:number[],i:number)=>(m[i]|m[i+1]<<8|m[i+2]<<16|m[i+3]<<24)>>>0;
function putWord(m:number[],i:number,n:number){for(let j=0;j<4;j++)m[i+j]=(n>>>(8*j))&255;}
export function simulate(lesson:Lesson,source:string,input:string,n=16):Run{
 const {capacity,repaired}=compile(lesson,source); const mode=lesson.id;
 const canary=mode==='canary'||mode==='capstone',nx=mode==='nx'||mode==='rop'||mode==='capstone';
 const extra=canary||mode==='adjacent'?4:0,ret=capacity+extra+4;
 const memory=Array(64).fill(0);putWord(memory,capacity+extra,0xbffff170);putWord(memory,ret,NORMAL);
 if(canary)memory.splice(capacity,4,0,0xca,0xfe,0x7a);
 if(mode==='read'){memory.fill(0);Array.from('PUBLIC MESSAGE').forEach((x,i)=>memory[i]=x.charCodeAt(0));Array.from('KEY!').forEach((x,i)=>memory[16+i]=x.charCodeAt(0));}
 if(mode==='integer'||mode==='uaf')memory.fill(0);
 let esp=BASE,ebp=BASE+ret-4,eip=0x08049040,eax=0;
 const touched:number[]=[],overflow:number[]=[],read:number[]=[],frames:Frame[]=[];
 const frame=(message:string,line=3)=>frames.push({memory:[...memory],touched:[...touched],overflow:[...overflow],read:[...read],esp,ebp,eip,eax,message,line});
 frame(mode==='uaf'?'Fresh 16-byte allocation. p and alias refer to this live object.':mode==='integer'?'Ready to calculate a 32-bit allocation size.':'Function prologue complete. Paused just before the memory operation.',0);
 const result:Run={frames,success:false,safe:false,title:'Ready',detail:'',output:'',capacity,returnOffset:ret,canary,nx,repaired};
 const reject=(detail:string)=>{frame(detail);result.safe=true;result.title='Input rejected safely';result.detail=detail;return result;};
 if(mode==='read'){
  if(!Number.isInteger(n)||n<0||n>64)throw Error('Read length must be an integer from 0 to 64.');
  if(repaired&&n>16)return reject('The source-capacity guard rejects n > 16 before reading.');
  for(let i=0;i<n;i++){read.push(i);if(i>=16)overflow.push(i);frame(`Read offset +${i}: ${byteHex(memory[i])}${i>=16?' — outside message!':''}`);}
  result.output=memory.slice(0,n).map(b=>b>=32&&b<127?String.fromCharCode(b):'·').join('');result.success=n>=20;result.safe=n<=16;result.title=n>16?'Response disclosed adjacent memory':'Response stayed inside message';result.detail=`${n} bytes read. ${Math.max(0,n-16)} bytes came from outside the source object.`;return result;
 }
 if(mode==='integer'){
  if(!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Item count must be an integer from 0 to 4294967295.');
  const required=n*16,allocated=required>>>0;result.required=required;result.allocated=allocated;
  if(repaired&&n>Math.floor(0xffffffff/16))return reject('Count rejected before multiplication: count > UINT32_MAX / 16.');
  eax=allocated;frame(`${n} × 16 = ${required} mathematically; uint32_t stores ${allocated}.`,1);
  const count=Math.min(required,32);for(let i=0;i<count;i++){memory[i]=0x41;touched.push(i);if(i>=allocated)overflow.push(i);frame(`Record writer byte ${i}: ${i>=allocated?'outside the wrapped allocation':'inside allocation'}.`,3);}
  result.success=required>allocated&&allocated>0;result.safe=required===allocated;result.title=result.safe?'Allocation size is sufficient':'Allocation arithmetic wrapped';result.detail=`Required ${required.toLocaleString()} bytes; allocated ${allocated.toLocaleString()}. Only the first 32 writes are modeled. No large allocation occurs.`;return result;
 }
 const payload=parsePayload(input);
 if(mode==='uaf'){
  if(!payload.length)throw Error('Enter at least one byte for the stale-pointer write.');
  if(repaired){memory[0]=payload[0];touched.push(0);frame('Write p[0] while the allocation is alive.');frame('Free the allocation. No aliases or later accesses remain.',4);result.safe=true;result.title='Lifetime respected';result.detail='All access ends before free.';return result;}
  frame('alias retains the address. free(p) ends the original object’s lifetime.',2);frame('p = NULL changes p only. The toy allocator reuses this block for a new flag.',3);
  memory[0]=payload[0];touched.push(0);overflow.push(0);frame(`alias[0] writes ${byteHex(payload[0])} into the new owner’s flag.`,4);result.success=payload[0]!==0;result.title='Dangling alias changed a new object';result.detail='The address is inside the old block, but the original object no longer exists.';return result;
 }
 const binary=['canary','shell','nx','rop','capstone'].includes(mode);
 let data=payload;if(!binary){const zero=payload.indexOf(0);data=payload.slice(0,zero<0?payload.length:zero);}
 if(repaired&&(binary?data.length>capacity:data.length>=capacity))return reject(`Capacity guard rejects ${data.length} input bytes before copying${binary?'.':' (plus the string terminator).'}`);
 if(mode==='offby'&&!repaired&&data.length>capacity)return reject('The buggy > check rejects this length. Try exactly the capacity to expose the off-by-one.');
 const writes=binary?data:[...data,0];
 for(let i=0;i<writes.length;i++){if(i>=64)break;memory[i]=writes[i];touched.push(i);if(i>=capacity)overflow.push(i);frame(`Write +${i}: ${byteHex(writes[i])}${!binary&&i===writes.length-1?' (NUL terminator)':''}${i>=capacity?' — outside name!':''}`);}
 result.safe=writes.length<=capacity;
 if(canary){const intact=word(memory,capacity)===0x7afeca00;frame(intact?'Canary matches. Proceed to function epilogue.':'Canary mismatch! Abort before leave/ret.',4);if(!intact){result.title='Stack protector stopped the return';result.detail='The write already corrupted memory. The canary detected it before control transfer.';return result;}}
 esp=BASE+ret;ebp=word(memory,ret-4);frame(`leave restores saved EBP (${hex(ebp)}) and positions ESP at saved EIP.`,canary?5:4);
 eip=word(memory,ret);esp+=4;frame(`ret pops ${hex(eip)} into EIP and advances ESP by 4.`,canary?6:5);
 if(mode==='stack'){result.success=data.length>0&&result.safe;result.title=result.safe?'A clean return':'The frame was corrupted';result.detail=result.safe?`${data.length} characters + 1 NUL fit in ${capacity} bytes.`:'Reset and use a nonempty input shorter than the buffer.';}
 else if(mode==='adjacent'){result.success=word(memory,capacity)!==0;result.title=result.success?'Authorization flag changed':'Flag is still zero';result.detail='The flag begins immediately after the array in this deliberately chosen layout.';}
 else if(mode==='offby'){result.success=data.length===capacity&&overflow.length===1;result.title=result.success?'One NUL crossed the boundary':'Boundary case not reached';result.detail=result.success?`The terminator changed saved EBP to ${hex(ebp)}. EIP can remain unchanged while a bug exists.`:'Use an input exactly as long as the array.';}
 else if((mode==='ret'||mode==='canary')&&eip===WIN){result.success=true;result.title='Control flow redirected to win()';result.detail='The saved return address selected a different function in this toy program.';}
 else if(eip===BASE){
  if(nx){frame('NX fault: instruction fetch from the stack is denied.');result.success=mode==='nx';result.title='NX blocked stack execution';result.detail='The return address was overwritten, but the stack page is not executable.';}
  else if(memory.slice(0,6).join(',')==='184,42,0,0,0,195'){eax=42;frame('Toy decoder: mov eax, 42; ret. Harmless badge sequence recognized.');result.success=mode==='shell';result.title='Injected instruction bytes recognized';result.detail='EAX is 42. This restricted emulator awards a badge; it does not execute host machine code or OS commands.';}
  else{result.title='Unsupported injected instruction bytes';result.detail='This decoder supports only b8 2a 00 00 00 c3 (mov eax, 42; ret).';}
 }
 else if((mode==='rop'||mode==='capstone')&&eip===POP){eax=word(memory,ret+4);esp+=4;frame(`pop eax consumes ${hex(eax)}. ESP advances by 4.`,7);eip=word(memory,ret+8);esp+=4;frame(`ret consumes the next gadget address ${hex(eip)}.`,8);result.success=eax===42&&eip===BADGE;result.title=result.success?'ROP chain earned the badge':'Chain did not reach the badge condition';result.detail=`EAX = ${eax}, EIP = ${hex(eip)}. Badge requires EAX 42 and EIP ${hex(BADGE)}. No injected stack code executes.`;}
 else{result.title=eip===NORMAL?'Returned to caller':'Unmapped instruction address';result.detail=eip===NORMAL?'The saved return address still points to the caller.':`${hex(eip)} is not a modeled code target. The toy process stops.`;}
 if(repaired&&result.safe){result.title='Copy stayed within bounds';result.detail='The accepted input fits the destination and returns normally.';result.success=false;}
 return result;
}
export function verifyRepair(lesson:Lesson,source:string):{pass:boolean;message:string}{
 const {repaired,capacity}=compile(lesson,source);if(!repaired)return {pass:false,message:'The original bug is still present. Apply a supported capacity or lifetime repair.'};
 const scenarios=lesson.id==='read'?[0,16,17,20,64].map(n=>({s:'',n})):lesson.id==='integer'?[0,1,268435455,268435456,268435457,0xffffffff].map(n=>({s:'',n})):lesson.id==='uaf'?['A','\\x00'].map(s=>({s,n:0})):['A','A'.repeat(capacity-1),'A'.repeat(capacity),'A'.repeat(capacity+1),'A'.repeat(60),'\\x00A'].map(s=>({s,n:0}));
 const pass=scenarios.every(({s,n})=>simulate(lesson,source,s,n).safe);return {pass,message:`${scenarios.length} modeled boundary cases ${pass?'passed':'failed'}. This checks the supported template, not arbitrary C correctness.`};
}
