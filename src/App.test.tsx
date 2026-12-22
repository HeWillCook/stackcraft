// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import App from './App';
import {lessons} from './curriculum';
// Exercise application state and controls without depending on editor geometry in jsdom.
vi.mock('@uiw/react-codemirror',()=>({default:({value,onChange}:{value:string;onChange:(s:string)=>void})=><textarea aria-label="C source editor" value={value} onChange={e=>onChange(e.target.value)}/>}));
beforeEach(()=>{
 const data=new Map<string,string>();
 vi.stubGlobal('localStorage',{getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,String(value)),clear:()=>data.clear()});
});
afterEach(cleanup);
const click=(name:string|RegExp)=>fireEvent.click(screen.getByRole('button',{name}));
describe('learning workflow',()=>{
 it('earns each milestone, advances missions, and retains progress after remount',()=>{
  const view=render(<App/>);
  click('Run simulation');
  expect(screen.getByText('50 XP')).toBeTruthy();
  click('Apply repair template');
  click('Verify & replay');
  expect(screen.getByText('80 XP')).toBeTruthy();
  click(/The last byte must store the NUL terminator/);
  expect(screen.getByText('100 XP')).toBeTruthy();
  click('Next mission');
  expect(screen.getByRole('heading',{level:1}).textContent).toContain(lessons[1].title);
  view.unmount();render(<App/>);
  expect(screen.getByText('100 XP')).toBeTruthy();
  expect(screen.getByText('MASTERED')).toBeTruthy();
 });
 it('stepping does not award the objective before completion and supports rewind',()=>{
  render(<App/>);click('Start stepping');
  expect(screen.getByText('0 XP')).toBeTruthy();
  for(let i=0;i<8;i++)click('Step');
  expect(screen.getByText('50 XP')).toBeTruthy();
  fireEvent.change(screen.getByRole('slider',{name:'Execution timeline'}),{target:{value:'0'}});
  expect(screen.getByText('1 / 9 events')).toBeTruthy();
  expect(screen.getByText('50 XP')).toBeTruthy();
 });
 it('rejects unsupported edits without awarding credit',()=>{
  render(<App/>);
  fireEvent.change(screen.getByRole('textbox',{name:'C source editor'}),{target:{value:'int main() {}'}});
  click('Run simulation');
  expect(screen.getByText(/Unsupported C edit/)).toBeTruthy();
  expect(screen.getByText('0 XP')).toBeTruthy();
 });
 it('reflects an edited capacity in the initial registers and handles mixed memory rows',()=>{
  render(<App/>);
  fireEvent.change(screen.getByRole('textbox',{name:'C source editor'}),{target:{value:lessons[0].source.replace('name[16]','name [ 9 ]')}});
  expect(screen.getByText('0xbffff109')).toBeTruthy();
  expect(screen.getByText('name / saved EBP')).toBeTruthy();
 });
 it('ignores malformed saved milestones and unknown lessons',()=>{
  localStorage.setItem('stackcraft-progress-v1',JSON.stringify({stack:null,ret:{exploit:'yes'},unknown:{exploit:true}}));
  render(<App/>);
  expect(screen.getByText('0 XP')).toBeTruthy();
 });
 it('allows inspecting every byte in the maximum overread',()=>{
  render(<App/>);click(/Read past the edge/);
  fireEvent.change(screen.getByRole('spinbutton',{name:'Read length'}),{target:{value:'64'}});
  click('Run simulation');
  expect(screen.getByTitle(/offset \+63/)).toBeTruthy();
  expect(screen.getByText(/48 bytes came from outside/)).toBeTruthy();
 });
});
