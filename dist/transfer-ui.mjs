import {backup,restore} from './transfer.mjs';
const get=id=>document.getElementById(id);
const status=message=>get('status').textContent=message;
let url;
get('backup').onclick=async()=>{
 try{
  const {file,code}=await backup(localStorage,sessionStorage);
  if(url)URL.revokeObjectURL(url);
  get('file').href=url=URL.createObjectURL(file);
  get('code').value=code;
  get('download').hidden=false;
  get('code').select();
  status('');
 }catch{status('Couldn’t back up this browser. Make sure it has your game and storage is available.')}
};
get('restore').onclick=async()=>{
 const button=get('restore');
 button.disabled=true;
 try{
  const links=await restore(get('source').files[0],get('secret').value,localStorage,sessionStorage);
  get('secret').value='';
  status('Game restored. Open pending challenges to retry their submissions.');
  for(const [i,query] of links.entries()){
   const a=document.createElement('a');
   a.href='/'+query;
   a.textContent=(query.startsWith('?room')?'Resume room':'Retry challenge')+' '+(i+1);
   get('resume').append(a);
  }
 }catch(error){
  status(error.message==='occupied'?'This browser already has a game. Use a fresh profile to protect both histories.':
   'Couldn’t restore. Check the file, recovery code and available storage.');
  button.disabled=false;
 }
};
