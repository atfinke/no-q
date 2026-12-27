import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupShortcuts} from '../dist/shortcuts.mjs';

function fixture(saved=new Map()){
 const button=()=>({
  attrs:new Map(),clicks:0,setAttribute(key,value){this.attrs.set(key,value)},
  removeAttribute(key){this.attrs.delete(key)},click(){this.clicks++;this.onclick?.()}
 });
 const buttons={'check':button(),'history-open':button(),'shortcuts-toggle':button()};
 const storage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
 const doc={getElementById:id=>buttons[id],addEventListener:(name,handle)=>{assert.equal(name,'keydown');doc.handler=handle}};
 let blocked=false;
 setupShortcuts(doc,storage,()=>blocked);
 const key=(key,options={})=>{
  let prevented=false;
  doc.handler({key,preventDefault:()=>{prevented=true},...options});
  return prevented;
 };
 return {buttons,doc,key,saved,block:()=>{blocked=true}};
}

test('D and H invoke the existing buttons once and advertise active shortcuts',()=>{
 const {buttons,key}=fixture();
 assert.equal(buttons.check.attrs.get('aria-keyshortcuts'),'D');
 assert.equal(buttons['history-open'].attrs.get('aria-keyshortcuts'),'H');
 assert.match(buttons.check.title,/D/);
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

test('shortcuts ignore editable event targets or focused elements, disabled controls and blocked play',()=>{
 const {buttons,key,doc,block}=fixture();
 const input={closest:selector=>selector.includes('input')?input:null};
 assert.equal(key('d',{target:input}),false);
 assert.equal(key('h',{composedPath:()=>[{isContentEditable:true}]}),false);
 doc.activeElement=input;
 assert.equal(key('d'),false);
 doc.activeElement=null;
 buttons['history-open'].disabled=true;
 assert.equal(key('h'),false);
 buttons.check.hidden=true;
 assert.equal(key('d'),false);
 buttons.check.hidden=false;
 block();
 assert.equal(key('d'),false);
 assert.equal(buttons.check.clicks+buttons['history-open'].clicks,0);
});

test('one toggle persists opt-out across a new setup and removes shortcut announcements',()=>{
 const {buttons,key,saved}=fixture();
 buttons['shortcuts-toggle'].click();
 assert.equal(buttons['shortcuts-toggle'].attrs.get('aria-pressed'),'false');
 assert.equal(buttons.check.attrs.has('aria-keyshortcuts'),false);
 assert.equal(buttons.check.title,'Word Check');
 assert.equal(key('d'),false);
 const next=fixture(saved);
 assert.equal(next.key('h'),false);
 next.buttons['shortcuts-toggle'].click();
 assert.equal(next.buttons['shortcuts-toggle'].attrs.get('aria-pressed'),'true');
 assert.equal(next.key('h'),true);
 assert.equal(fixture(saved).key('d'),true);
});
