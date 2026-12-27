// Binary search a sorted newline-delimited constant. No per-isolate Set
// construction, parsing, D1 reads or asset fetches during a move.
export function contains(text,word,lo=0){
 let hi=text.length;
 while(lo<hi){
  const middle=(lo+hi)>>>1;
  const start=text.lastIndexOf('\n',middle-1)+1;
  const end=text.indexOf('\n',middle);
  const entry=text.slice(start,end);
  if(entry===word)return true;
  if(entry<word)lo=end+1;
  else hi=start;
 }
 return false;
}
