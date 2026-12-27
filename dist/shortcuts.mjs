// Single-letter shortcuts are optional and only dispatch existing controls.
export function setupShortcuts(doc,storage,blocked){
 const actions={d:[doc.getElementById('check'),'Word Check'],h:[doc.getElementById('history-open'),'Game History']};
 const toggle=doc.getElementById('shortcuts-toggle');
 const key='noq-shortcuts';
 let enabled=true;
 try{enabled=storage?.getItem(key)!=='off'}catch{}
 function paint(){
  toggle.setAttribute('aria-pressed',String(enabled));
  toggle.title='Keyboard shortcuts '+(enabled?'on':'off')+' (D: Word Check, H: Game History)';
  for(const [letter,[button,label]] of Object.entries(actions)){
   button.title=enabled?label+' ('+letter.toUpperCase()+')':label;
   if(enabled)button.setAttribute('aria-keyshortcuts',letter.toUpperCase());
   else button.removeAttribute('aria-keyshortcuts');
  }
 }
 toggle.onclick=()=>{
  enabled=!enabled;
  try{storage?.setItem(key,enabled?'on':'off')}catch{}
  paint();
 };
 paint();
 const editable=node=>node?.isContentEditable||
  node?.closest?.('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"]');
 doc.addEventListener('keydown',event=>{
  if(!enabled||event.defaultPrevented||event.repeat||event.isComposing||event.keyCode===229||
   event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
  const letter=event.key?.toLowerCase();
  if(!Object.hasOwn(actions,letter)||blocked())return;
  const action=actions[letter];
  if(editable(doc.activeElement)||editable(event.target)||event.composedPath?.().some(editable))return;
  const [button]=action;
  if(button.hidden||button.disabled||button.closest?.('[inert],[hidden]'))return;
  event.preventDefault();
  button.click();
 });
}
