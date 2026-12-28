export function setupShortcuts(doc,blocked){
 const actions={d:doc.getElementById('check'),h:doc.getElementById('history-open')};
 const dialogs={d:doc.getElementById('review'),h:doc.getElementById('history-dialog')};
 for(const [letter,button] of Object.entries(actions)){
  button.setAttribute('aria-keyshortcuts',letter.toUpperCase());
 }
 const editable=node=>node?.isContentEditable||
  node?.closest?.('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"]');
 doc.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.repeat||event.isComposing||event.keyCode===229||
   event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
  const letter=event.key?.toLowerCase();
  if(!Object.hasOwn(actions,letter))return;
  if(blocked())return;
  if(editable(doc.activeElement)||editable(event.target)||event.composedPath?.().some(editable))return;
  let button=actions[letter];
  const open=doc.querySelectorAll('dialog[open]');
  if(open.length){
   if(open.length!==1||open[0]!==dialogs[letter])return;
   if(letter==='h'&&doc.getElementById('history-list').hidden)return;
   button=doc.getElementById(letter==='d'?'close-review':'history-done');
  }
  if(button.hidden||button.disabled||button.closest?.('[inert],[hidden]'))return;
  event.preventDefault();
  button.click();
 });
}
