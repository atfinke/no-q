export function setupShortcuts(doc,blocked){
 const actions={d:doc.getElementById('check'),h:doc.getElementById('history-open')};
 for(const [letter,button] of Object.entries(actions)){
  button.setAttribute('aria-keyshortcuts',letter.toUpperCase());
 }
 const editable=node=>node?.isContentEditable||
  node?.closest?.('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"]');
 doc.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.repeat||event.isComposing||event.keyCode===229||
   event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
  const letter=event.key?.toLowerCase();
  if(!Object.hasOwn(actions,letter)||blocked())return;
  if(editable(doc.activeElement)||editable(event.target)||event.composedPath?.().some(editable))return;
  const button=actions[letter];
  if(button.hidden||button.disabled||button.closest?.('[inert],[hidden]'))return;
  event.preventDefault();
  button.click();
 });
}
