import {describe,it,expect} from 'vitest';
import {lessons} from './curriculum';
import {simulate,parsePayload,verifyRepair,compile,BASE,WIN,POP,BADGE} from './engine';
const byId=(id:string)=>lessons.find(l=>l.id===id)!;
const solutions:Record<string,{input:string;n?:number}>={
 stack:{input:'HELLO'},adjacent:{input:'A'.repeat(17)},ret:{input:'A'.repeat(20)+'\\xd6\\x91\\x04\\x08'},offby:{input:'A'.repeat(16)},read:{input:'',n:20},
 canary:{input:'A'.repeat(16)+'\\x00\\xca\\xfe\\x7aBBBB\\xd6\\x91\\x04\\x08'},
 shell:{input:'\\xb8\\x2a\\x00\\x00\\x00\\xc3'+'A'.repeat(14)+'\\x00\\xf1\\xff\\xbf'},
 nx:{input:'\\xb8\\x2a\\x00\\x00\\x00\\xc3'+'A'.repeat(14)+'\\x00\\xf1\\xff\\xbf'},
 rop:{input:'A'.repeat(20)+'\\x10\\x92\\x04\\x08\\x2a\\x00\\x00\\x00\\x20\\x92\\x04\\x08'},
 integer:{input:'',n:268435457},uaf:{input:'A'},capstone:{input:'A'.repeat(16)+'\\x00\\xca\\xfe\\x7aBBBB\\x10\\x92\\x04\\x08\\x2a\\x00\\x00\\x00\\x20\\x92\\x04\\x08'}
};
describe('curriculum is executable and repairs block the demonstrated bug',()=>{
 for(const lesson of lessons){it(`${lesson.id}: objective and repair`,()=>{const {input,n}=solutions[lesson.id];const vulnerable=simulate(lesson,lesson.source,input,n);expect(vulnerable.success).toBe(true);const fixed=simulate(lesson,lesson.fixed,input,n);expect(fixed.safe).toBe(true);expect(fixed.frames.at(-1)!.overflow).toEqual([]);expect(verifyRepair(lesson,lesson.fixed).pass).toBe(true);expect(verifyRepair(lesson,lesson.source).pass).toBe(false);});}
});
describe('machine semantics',()=>{
 it('copies a terminator after the last character',()=>{const l=byId('stack'),r=simulate(l,l.source,'HELLO');expect(r.frames[6].memory.slice(0,6)).toEqual([72,69,76,76,79,0]);expect(r.frames.at(-1)!.esp).toBe(BASE+24);});
 it('stops strcpy at embedded zeros but not memcpy',()=>{const l=byId('stack'),raw=byId('rop');expect(simulate(l,l.source,'A\\x00B').frames.at(-1)!.memory.slice(0,3)).toEqual([65,0,0]);expect(simulate(raw,raw.source,'A\\x00B').frames.at(-1)!.memory.slice(0,3)).toEqual([65,0,66]);});
 it('return address is little-endian',()=>{const l=byId('ret');expect(simulate(l,l.source,solutions.ret.input).frames.at(-1)!.eip).toBe(WIN);expect(simulate(l,l.source,'A'.repeat(20)+'\\x08\\x04\\x91\\xd6').success).toBe(false);});
 it('a canary aborts before ret',()=>{const l=byId('canary'),r=simulate(l,l.source,'A'.repeat(28));expect(r.success).toBe(false);expect(r.title).toMatch(/protector/);expect(r.frames.at(-1)!.eip).not.toBe(0x41414141);});
 it('NX blocks code fetch, not the earlier write',()=>{const l=byId('nx'),r=simulate(l,l.source,solutions.nx.input);expect(r.frames.at(-1)!.overflow.length).toBe(8);expect(r.frames.at(-1)!.eax).toBe(0);expect(r.frames.at(-1)!.eip).toBe(BASE);});
 it('ROP consumes value and next address in order',()=>{const l=byId('rop'),r=simulate(l,l.source,solutions.rop.input);const atPop=r.frames.find(f=>f.eip===POP)!;expect(atPop.esp).toBe(BASE+24);expect(r.frames.at(-1)!.eax).toBe(42);expect(r.frames.at(-1)!.eip).toBe(BADGE);expect(r.frames.at(-1)!.esp).toBe(BASE+32);});
 it('overreads expose secret without modifying memory',()=>{const l=byId('read'),r=simulate(l,l.source,'',20);expect(r.output).toContain('KEY!');expect(r.frames.at(-1)!.memory).toEqual(r.frames[0].memory);expect(r.frames.at(-1)!.touched).toEqual([]);});
 it('off-by-one is exactly one invalid byte',()=>{const l=byId('offby'),r=simulate(l,l.source,'A'.repeat(16));expect(r.frames.at(-1)!.overflow).toEqual([16]);expect(r.frames.at(-1)!.ebp).toBe(0xbffff100);expect(simulate(l,l.source,'A'.repeat(17)).safe).toBe(true);});
 it('integer multiplication wraps at 32 bits',()=>{const l=byId('integer'),r=simulate(l,l.source,'',268435457);expect(r.required).toBe(4294967312);expect(r.allocated).toBe(16);expect(r.frames.at(-1)!.overflow[0]).toBe(16);});
 it('capacity changes affect the modeled layout',()=>{const l=byId('ret'),src=l.source.replace('name[16]','name[24]'),r=simulate(l,src,'A'.repeat(28)+'\\xd6\\x91\\x04\\x08');expect(r.returnOffset).toBe(28);expect(r.success).toBe(true);});
});
describe('input and unsupported code are rejected',()=>{
 it('supports ASCII and explicit byte escapes',()=>{expect(parsePayload('A\\x42\\0\\n\\\\')).toEqual([65,66,0,10,92]);});
 it.each(['\\x','\\xq0','\\z','é','A'.repeat(65)])('rejects malformed input %s',s=>expect(()=>parsePayload(s)).toThrow());
 it('rejects code it does not model instead of pretending to compile',()=>{const l=byId('stack');expect(()=>compile(l,l.source.replace('strcpy','memmove'))).toThrow(/Unsupported/);});
 it('allows whitespace/comments without changing behavior',()=>{const l=byId('stack');expect(compile(l,l.fixed+'\n// testing').repaired).toBe(true);});
 it.each([-1,1.5,65,NaN])('rejects invalid read count %s',n=>{const l=byId('read');expect(()=>simulate(l,l.source,'',n)).toThrow();});
});

describe('capacity parsing uses the same C normalization as template validation',()=>{
 it('honors whitespace and comments in the declaration',()=>{
  const l=byId('ret');
  const source=l.source.replace('name[16]','name /* capacity */ [ 9 ]');
  expect(compile(l,source).capacity).toBe(9);
  expect(simulate(l,source,'A'.repeat(13)+'\\xd6\\x91\\x04\\x08').success).toBe(true);
 });
 it('cannot hide an out-of-range capacity using whitespace',()=>{
  const l=byId('stack');
  expect(()=>compile(l,l.source.replace('name[16]','name [ 99 ]'))).toThrow(/8–32/);
 });
});
