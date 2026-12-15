// The search box in the top banner narrows the open page's tables. Every Table reads the
// term from this context; a page that also counts or charts what is shown can read it too.
import {createContext,useContext} from 'react';

export const SearchContext=createContext('');
export const usePageSearch=()=>useContext(SearchContext);

// The text a row can be found by: its own values and those one level down (lists, nested records).
function words(value,depth=0){
  if(value==null||typeof value==='boolean')return '';
  if(typeof value==='string'||typeof value==='number')return String(value);
  if(depth>1||typeof value!=='object')return '';
  return Object.values(value).map(v=>words(v,depth+1)).join(' ');
}

// True when every word of the search appears somewhere in the row (case and accents ignored).
export function matchesSearch(row,query){
  const fold=text=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  const terms=fold(String(query||'')).split(/\s+/).filter(Boolean);
  if(!terms.length)return true;
  const haystack=fold(words(row));
  return terms.every(term=>haystack.includes(term));
}
