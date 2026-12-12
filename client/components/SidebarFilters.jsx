// The page's filters live in the sidebar, under the page list. A page wraps its filter
// controls in <InSidebar>; they are drawn into the sidebar's Filters panel (a React
// portal, so they keep the page's state and handlers). Without a sidebar they stay in place.
import React,{createContext,useContext} from 'react';
import {createPortal} from 'react-dom';

export const FilterSlot=createContext(null);
// Set to true around a part of the page that is hidden, so its filters are not shown.
export const SidebarHidden=createContext(false);

export function InSidebar({children,title,id,className=''}){
  const node=useContext(FilterSlot),hidden=useContext(SidebarHidden);
  if(hidden)return null;
  const body=<div id={id} className={`sidebar-filter-group ${className}`}>{title&&<p className="sidebar-filter-title">{title}</p>}{children}</div>;
  return node?createPortal(body,node):body;
}
