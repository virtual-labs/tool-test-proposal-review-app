import React from 'react';
import {Table} from './Common.jsx';

export function PicSummary({summary}){
 const columns=[{key:'status',label:'Status',sortable:false},{key:'proposals',label:'Proposals',sortable:false},{key:'experiments',label:'Experiments',sortable:false,render:row=><>{row.experiments}{row.missingExperiments>0&&<span className="muted small"> (incomplete: {row.missingExperiments} proposal(s) missing a valid count)</span>}</>}];
 return <>
  <section className="card proposal-region pic-summary"><div className="proposal-sticky-tools"><h2>Institute Summary</h2></div><p className="muted small">Submitted counts all institute proposals, including those awaiting review. Both summaries follow Domain and Set only; review Status, Selection Status and card choices do not change them.</p><Table label="Institute Summary" rows={summary.institute} getKey={row=>row.status} columns={columns}/></section>
  <section className="card proposal-region pic-summary"><div className="proposal-sticky-tools"><h2>Domain-wise Summary</h2></div><Table label="PIC Domain-wise Summary" rows={summary.domains} getKey={row=>JSON.stringify([row.domain,row.status])} columns={[{key:'domain',label:'Domain',sortable:false,render:row=>row.status==='Submitted'?row.domain:<span className="sr-only">{row.domain}</span>},...columns]}/></section>
 </>;
}
