import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupShortcuts} from '../dist/shortcuts.mjs';

function fixture(){
 const button=title=>({
  title,attrs:new Map(),clicks:0,setAttribute(key,value){this.attrs.set(key,value)},
  click(){this.clicks++}
 });
 const buttons={check:button('Word Check'),'history-open':button('Game History')};
 const doc={getElementById:id=>buttons[id],addEventListener:(name,handle)=>{assert.equal(name,'keydown');doc.handler=handle}};
 let blocked=false;
 setupShortcuts(doc,()=>blocked);
 const key=(key,options={})=>{
  let prevented=false;
  doc.handler({key,preventDefault:()=>{prevented=true},...options});
  return prevented;
 };
 return {buttons,doc,key,block:()=>{blocked=true}};
}

test('D and H invoke the existing buttons once without changing their tooltips',()=>{
 const {buttons,key}=fixture();
 assert.equal(buttons.check.attrs.get('aria-keyshortcuts'),'D');
 assert.equal(buttons['history-open'].attrs.get('aria-keyshortcuts'),'H');
 assert.equal(buttons.check.title,'Word Check');
 assert.equal(buttons['history-open'].title,'Game History');
 assert.equal(key('d'),true);assert.equal(key('H'),true);
 assert.equal(buttons.check.clicks,1);assert.equal(buttons['history-open'].clicks,1);
});

test('shortcuts ignore modifiers, IME, repeats, other keys and consumed events',()=>{
 const {buttons,key}=fixture();
 for(const options of [{metaKey:true},{ctrlKey:true},{altKey:true},{shiftKey:true},
  {isComposing:true},{keyCode:229},{repeat:true},{defaultPrevented:true}]){
  assert.equal(key('d',options),false);assert.equal(key('h',options),false);
 }
 for(const k of ['Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter',' '])assert.equal(key(k),false);
 assert.equal(buttons.check.clicks+buttons['history-open'].clicks,0);
});

test('shortcuts ignore editable event targets or focused elements',()=>{
 const {buttons,key,doc}=fixture();
 const input={closest:selector=>selector.includes('input')?input:null};
 assert.equal(key('d',{target:input}),false);
 assert.equal(key('h',{composedPath:()=>[{isContentEditable:true}]}),false);
 doc.activeElement=input;
 assert.equal(key('d'),false);
 assert.equal(buttons.check.clicks+buttons['history-open'].clicks,0);
});

test('shortcuts skip disabled, hidden or inert controls and blocked play',()=>{
 const {buttons,key,block}=fixture();
 buttons['history-open'].disabled=true;
 assert.equal(key('h'),false);
 buttons.check.hidden=true;
 assert.equal(key('d'),false);
 buttons.check.hidden=false;
 buttons.check.closest=selector=>selector.includes('[inert]')?{}:null;
 assert.equal(key('d'),false);
 delete buttons.check.closest;
 block();
 assert.equal(key('d'),false);
 assert.equal(buttons.check.clicks+buttons['history-open'].clicks,0);
});
