import {fixtureTables} from './fixtures.js';
export function picSummaryTables(){
 const tables=fixtureTables(),ph=tables.Proposals[0],rh=[...tables['Completed Reviews'][0],'Selected'];tables.Proposals=[ph];tables['Completed Reviews']=[rh];
 for(const [id,domain,count,selected,institute] of [['A_1','CSE',8,'Yes','IIT'],['A_2','CSE',10,'Yes','IIT'],['B_3','ECE',4,'On Hold','IIT'],['B_4','ECE',3,'No','IIT'],['A_5','CSE',2,null,'IIT'],['A_6','CSE','', '-', 'IIT'],['A_OTHER','CSE',99,'Yes','Other Institute']]){
  const proposal={'Proposal ID':id,Domain:domain,'Lab/Proposal Name':id,'No. of Experiments':count,'Institute Name':institute,'Assigned LDC':'Reviewer',Status:selected===null?'Pending':'Reviewed'};
  tables.Proposals.push(ph.map(h=>proposal[h]??''));
  if(selected!==null){const review={'Proposal ID':id,'Review ID':'R_'+id,'Proposal Name':id,Domain:domain,'Reviewer Email':'ldc@example.com',Reviewer:'Reviewer','Institute Name':'Other Institute',Selected:selected};tables['Completed Reviews'].push(rh.map(h=>review[h]??''));}
 }
 return tables;
}
