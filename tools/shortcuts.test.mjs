import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupShortcuts} from '../dist/shortcuts.mjs';

function fixture(){
 const button=title=>({
  title,attrs:new Map(),clicks:0,setAttribute(key,value){this.attrs.set(key,value)},
  click(){this.clicks++}
 });
 const buttons={
  check:button('Word Check'),'history-open':button('Game History'),
  'close-review':button('Close word check'),'history-done':button('Close history')
 };
 const dialogs={review:{open:false},'history-dialog':{open:false},rooms:{open:false}};
 const list={hidden:false};
 const doc={
  getElementById:id=>id==='history-list'?list:buttons[id]??dialogs[id],
  querySelectorAll(selector){
   assert.equal(selector,'dialog[open]');
   return Object.values(dialogs).filter(dialog=>dialog.open);
  },
  addEventListener(name,handle){assert.equal(name,'keydown');doc.handler=handle}
 };
 let blocked=false;
 setupShortcuts(doc,()=>blocked);
 const key=(key,options={})=>{
  let prevented=false;
  doc.handler({key,preventDefault:()=>{prevented=true},...options});
  return prevented;
 };
 return {buttons,dialogs,list,doc,key,block:()=>{blocked=true}};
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

test('only the matching shortcut clicks the open view’s close button',()=>{
 const {buttons,dialogs,key}=fixture();
 dialogs.review.open=true;
 assert.equal(key('h'),false);
 assert.equal(key('d'),true);
 assert.equal(buttons['close-review'].clicks,1);
 dialogs.review.open=false;
 dialogs['history-dialog'].open=true;
 assert.equal(key('d'),false);
 assert.equal(key('h'),true);
 assert.equal(buttons['history-done'].clicks,1);
 assert.equal(buttons.check.clicks+buttons['history-open'].clicks,0);
});

test('shortcuts leave solved results, History subviews and stacked dialogs open',()=>{
 const {buttons,dialogs,list,key}=fixture();
 dialogs.review.open=true;
 buttons['close-review'].hidden=true;
 assert.equal(key('d'),false);
 dialogs.review.open=false;
 dialogs['history-dialog'].open=true;
 list.hidden=true;
 assert.equal(key('h'),false);
 list.hidden=false;
 dialogs.rooms.open=true;
 assert.equal(key('h'),false);
 assert.equal(key('d'),false);
 assert.equal(buttons['close-review'].clicks+buttons['history-done'].clicks,0);
});
