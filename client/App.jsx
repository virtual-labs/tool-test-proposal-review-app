import {ViewStateContext,useViewState,resetViewFilters} from './view-state.js';
import {PicSummaryDashboard} from './components/PicSummary.jsx';
import {AdminSummary,LdcSummary,Summary} from './components/Summary.jsx';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {rpc,initialAnswers} from './api.js';
import {useResource} from './hooks.js';
import {Login} from './components/Login.jsx';
import {Help,UserGuide} from './components/Common.jsx';
import {AdminSelectionDashboard,ReviewerDashboard,SelectionDashboard,Board,Monitor,Directory,AssistantWorkspace,AssistantInbox} from './components/Boards.jsx';
import {ReviewForm,ReviewView} from './components/Review.jsx';
import {Ranking,RankMonitor} from './components/Ranking.jsx';
import {ManageUsers,Assignments,Experiments} from './components/Admin.jsx';
import {FilterSlot} from './components/SidebarFilters.jsx';
import {SearchContext} from './components/PageSearch.jsx';
import {LabPlanning,PlanApprovals,AllowedLabs,Developers,MyExperiments,DevDashboard,Release} from './components/Development.jsx';

export function App(){
  const [session,setSession]=useState(null),[checking,setChecking]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [selectionEdits,setSelectionEdits]=useState({});
  const [view,setTransientView]=useState(null),[revision,setRevision]=useState(0),[help,setHelp]=useState(false),[detail,setDetail]=useState(null),[work,setWork]=useState(null),[dirty,setDirty]=useState(false),[recovery,setRecovery]=useState(null),[rankRestore,setRankRestore]=useState(null),[files,setFiles]=useState([]);
  const returnView=useRef('workspace'),urls=useRef([]),lastEmail=useRef('');
  const report=useCallback(err=>{
    setError(err.message||String(err));
    if(err.status===401||String(err.message).includes('AUTH_REQUIRED:')){setSession(null);setTransientView(null);setDetail(null);setDirty(false);setNotice('Sign in again. Unsaved changes remain available in this tab for the same account.');}
  },[]);
  const {data:app,loading}=useResource('getInitialData',[],`${revision}:${session?.activeRole||''}:${session?.email||''}`,report,!!session);
  const identity=session?.email&&app?.user?.role?JSON.stringify([session.email.toLowerCase(),app.user.role]):'';
  const [savedView,setSavedView]=useViewState('dashboard','',identity);
  // Collapsed sidebar modules, remembered for the session; the Filters panel's place in the sidebar.
  const [closedText,setClosedText]=useViewState('nav:closed','',identity),closed=closedText?closedText.split('|'):[],setClosed=list=>setClosedText(list.join('|'));
  const [filterSlot,setFilterSlot]=useState(null);
  const [filtersClosed,setFiltersClosed]=useViewState('filters:closed','',identity);
  // The banner's search narrows the open page; it starts empty on each page.
  const [search,setSearch]=useState('');
  // When the data was last loaded, shown beside the banner's Refresh button.
  const [updatedAt,setUpdatedAt]=useState(()=>Date.now()),[clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{if(app)setUpdatedAt(Date.now());},[app]);
  useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),30000);return ()=>clearInterval(timer);},[]);
  const minutes=Math.floor(Math.max(0,clock-updatedAt)/60000);
  const updatedAgo=minutes<1?'just now':minutes<60?`${minutes} min ago`:`${Math.floor(minutes/60)} h ago`;
  // The sidebar stays in view while the page scrolls. Until the header has scrolled away,
  // it is shortened by the header's visible part so its bottom (the Filters panel) shows.
  useEffect(()=>{
    const update=()=>{const header=document.getElementById('appHeader'),side=document.getElementById('appSidebar');if(header&&side)side.style.setProperty('--sidebar-gap',`${Math.max(0,Math.round(header.getBoundingClientRect().bottom))}px`);};
    update();addEventListener('scroll',update,{passive:true});addEventListener('resize',update);
    return ()=>{removeEventListener('scroll',update);removeEventListener('resize',update);};
  });
  function setView(next){setTransientView(next);if(next&&!['view','review'].includes(next))setSavedView(next);}
  useEffect(()=>{let active=true;rpc('session').then(result=>{if(active&&result.authenticated){lastEmail.current=result.email;setSession(result);}}).catch(err=>{if(active)report(err);}).finally(()=>{if(active)setChecking(false);});return ()=>{active=false;};},[report]);
  useEffect(()=>{const handler=event=>{if(dirty||busy||recovery){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',handler);return ()=>window.removeEventListener('beforeunload',handler);},[dirty,busy,recovery]);
  useEffect(()=>()=>urls.current.forEach(url=>URL.revokeObjectURL(url)),[]);
  useEffect(()=>{
    if(!session)return;let cancelled=false;
    const check=async()=>{if(document.hidden||busy)return;try{await rpc('session');}catch(err){if(!cancelled)report(err);}};
    const timer=setInterval(check,60000);window.addEventListener('focus',check);
    return ()=>{cancelled=true;clearInterval(timer);window.removeEventListener('focus',check);};
  },[session,busy,report]);
  const run=useCallback(async(action,args=[],{publicAction=false}={})=>{
    setBusy(true);setError('');
    try{const result=await rpc(action,...(publicAction?args:['cookie',...args]));if(action==='requestOtp')setNotice(result.message);return result;}
    catch(err){report(err);return null;}finally{setBusy(false);}
  },[report]);
  const user=app?.user,isMonitor=['Admin','PIC'].includes(user?.role),developer=user?.role==='Lab Developer',defaultView=developer?'devWork':isMonitor?'admin':'workspace';
  const allowedViews=developer?['devWork']:user?.role==='Admin'?['admin','reviewers','ranking','selection','users','domainSummary','instituteSummary','manageUsers','assignments','experiments']:user?.role==='PIC'?['admin','ranking','summary']:user?.role==='Assistant Reviewer'?['workspace','summary']:['workspace','ranking','selection','domain','summary',...((app?.assistantReviews||[]).length?['assistant']:[])];
  if(app?.development&&['admin','pic'].includes(app.development.role)&&['Admin','PIC'].includes(user?.role)){allowedViews.push('devDashboard','devPlanning','devDevelopers');if(app.development.role==='admin'&&user.role==='Admin')allowedViews.push('devApprovals','devAllowed','devRelease');}
  const activeView=view||(allowedViews.includes(savedView)?savedView:defaultView);
  useEffect(()=>{setSearch('');},[activeView]);
  function canLeave(){return !dirty||window.confirm('You have unsaved changes. Discard them and continue?');}
  function discard(){setSelectionEdits({});setDirty(false);setRecovery(null);setRankRestore(null);}
  function navigate(next){if(busy||!canLeave())return;discard();setView(next);setError('');setNotice('');}
  const adminDirty=useCallback(value=>setDirty(value),[]);
  function adminSaved(message){setRevision(n=>n+1);setNotice(message);}
  function onDirty(value,payload){setDirty(value);setRecovery(value?{...payload,email:session.email}:null);}
  function updateWork(next){setWork(next);onDirty(JSON.stringify(next.answers)!==JSON.stringify(next.baseline),{type:'review',work:next});}
  async function openProposal(id){if(!canLeave())return;const result=await run('getProposal',[id]);if(result){discard();returnView.current=activeView;const answers=initialAnswers(result);setWork({proposal:result,answers,baseline:answers});setView('review');}}
  async function openReview(id,assistant=false){if(!canLeave())return;const result=await run(assistant?'getAssistantReview':'getReview',[id]);if(result){discard();returnView.current=activeView;setDetail(result);setView('view');}}
  async function download(ids){
    const prepared=[],failed=[];
    setBusy(true);setError('');
    try{for(const id of [...new Set(ids)]){
      try{
        const result=await rpc('downloadReview','cookie',id);
        if(result.mimeType!=='application/pdf'||!result.fileName?.endsWith('.pdf')||typeof result.base64!=='string')throw new Error('Invalid PDF response');
        const raw=atob(result.base64);if(!raw.startsWith('%PDF-'))throw new Error('Invalid PDF file');
        const url=URL.createObjectURL(new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'application/pdf'}));urls.current.push(url);
        const link=document.createElement('a');link.href=url;link.download=result.fileName;document.body.append(link);link.click();link.remove();prepared.push({url,name:result.fileName});
      }catch(err){if(err.status===401){report(err);break;}failed.push(`${id}: ${err.message}`);}
    }setFiles(old=>[...old,...prepared]);setNotice(`${prepared.length} review PDF(s) prepared.${failed.length?' Some downloads failed: '+failed.join('; '):''}`);}finally{setBusy(false);}
  }
  function signedIn(result){
    if(lastEmail.current&&lastEmail.current!==result.email){setSelectionEdits({});setRecovery(null);setWork(null);setRankRestore(null);setDetail(null);urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current=[];setFiles([]);}
    lastEmail.current=result.email;setSession(result);setView(null);setNotice('');setRevision(v=>v+1);
  }
  async function logout(){if(busy||!canLeave())return;const result=await run('logout');if(result){discard();setSession(null);setView(null);setWork(null);setDetail(null);urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current=[];setFiles([]);setNotice('Signed out.');}}
  async function switchRole(role){if(busy||!canLeave())return;const result=await run('switchRole',[role]);if(result){discard();setSession({...session,activeRole:role});setView(null);setRevision(n=>n+1);}}
  function saved(result,submit){discard();setWork(null);setView(returnView.current);setRevision(n=>n+1);setNotice(submit?(user.role==='Assistant Reviewer'?'Your review was submitted to the LDC.':result.alreadySaved?result.message:'Your final review has been submitted successfully.'+(result.emailSent===false?' Confirmation email could not be sent; do not resubmit.':'')):'Draft saved. You can return later to edit and submit your final review.');}
  function restore(){if(recovery.type==='selections'){setSelectionEdits(recovery.edits);setView('selection');}else if(recovery.type==='review'){setWork(recovery.work);setView('review');}else{setRankRestore(recovery);setView('ranking');}setDirty(true);setNotice('Unsaved work restored. Check it before saving.');}
  function changeSelection(row,value,field='selected'){
    const next={...selectionEdits};
    const original=next[row.id]||{id:row.id,version:row.selectionVersion||'',expectedSelected:row.selected||'-',expectedRemarks:row.remarks||'',selected:row.selected||'-',remarks:row.remarks||''};
    const updated={...original,[field]:value};
    if(updated.selected===original.expectedSelected&&updated.remarks===original.expectedRemarks)delete next[row.id];else next[row.id]=updated;
    setSelectionEdits(next);onDirty(Object.keys(next).length>0,{type:'selections',edits:next});
  }
  async function submitSelections(){
    const result=await run('saveProposalSelections',[{selections:Object.values(selectionEdits)}]);
    if(result?.success){discard();setRevision(n=>n+1);setNotice('Proposal selections saved. Selected proposals are available in Domain Dashboard.');}
  }
  async function shareReviews(rows,shared){
    if(dirty){setNotice('Save or discard your unsaved changes before changing sharing.');return false;}
    const result=await run('saveReviewSharing',[{shared,proposals:rows.map(r=>({id:r.id,version:r.sharingVersion,expectedShared:r.shared}))}]);
    if(result?.success){setRevision(n=>n+1);setNotice(shared?'Reviews shared with other active LDCs in your domain.':'Sharing revoked. Future recipient views and downloads are blocked.');return true;}
    return false;
  }
  const actions={onOpen:openProposal,onView:openReview,onDownload:download,busy};
  const nav=user?.role==='Admin'?[['admin','Review Dashboard'],['ranking','Rank Dashboard'],['selection','Selection Dashboard'],['reviewers','Reviewer Dashboard'],['domainSummary','Domain Summary'],['instituteSummary','Institute Summary'],['users','User Dashboard'],['manageUsers','Manage Users'],['assignments','Assignments'],['experiments','Experiments']]:user?.role==='PIC'?[['admin','PIC Dashboard'],['ranking','Rank Dashboard']]:user?.role==='Assistant Reviewer'?[['workspace','My Workspace']]:[['workspace','My Workspace'],['ranking','My Rank Dashboard'],['selection','My Selection Dashboard'],['domain','Domain Dashboard']];
  // Sidebar: the module's pages, then an Admin section that only Admins see. Hiding a link is a
  // convenience; every action is checked again on the server.
  const navItems=user&&!developer?[...nav,...(user.role==='Admin'?[]:[['summary','Summary Dashboard']]),...(user.role==='LDC'&&(app?.assistantReviews||[]).length?[['assistant','My Assistant Reviewers Dashboard']]:[])]:[],adminKeys=['users','manageUsers','assignments','experiments'],devItems=[['devWork','My Experiments'],['devDashboard','Development Dashboard'],['devPlanning','Lab Planning'],['devDevelopers','Developers'],['devApprovals','Plan Approvals'],['devAllowed','Allowed Labs'],['devRelease','Release']].filter(([key])=>allowedViews.includes(key));
  const adminProps={revision,onError:report,busy,run,onSaved:adminSaved,onDirty:adminDirty};
  // The sidebar tree: each module, and under it its pages grouped (Proposal Review: Dashboards and Summary).
  const SUMMARY_KEYS=['domainSummary','instituteSummary','summary'];
  const branch=(label,items)=>({label,items:items.filter(Boolean)});
  const reviewItems=navItems.filter(([key])=>!adminKeys.includes(key)),inDev=keys=>devItems.filter(([key])=>keys.includes(key));
  const tree=[
    !developer&&{key:'review',label:'Proposal Review',groups:[branch('Dashboards',reviewItems.filter(([key])=>!SUMMARY_KEYS.includes(key))),branch('Summary',reviewItems.filter(([key])=>SUMMARY_KEYS.includes(key)))]},
    devItems.length>0&&{key:'development',label:'Development Tracking',groups:[branch('Dashboards',inDev(['devDashboard','devWork'])),branch('Planning',inDev(['devPlanning','devApprovals','devAllowed'])),branch('Manage',inDev(['devDevelopers','devRelease']))]},
    user?.role==='Admin'&&{key:'admin',label:'Admin',groups:[branch('Users',navItems.filter(([key])=>['users','manageUsers'].includes(key))),branch('Review setup',navItems.filter(([key])=>['assignments','experiments'].includes(key)))]}
  ].filter(Boolean).map(module=>({...module,groups:module.groups.filter(group=>group.items.length)})).filter(module=>module.groups.length);
  const toggleModule=key=>setClosed(closed.includes(key)?closed.filter(k=>k!==key):[...closed,key]);
  const navButton=([key,label])=><button key={key} className="secondary compact" id={{domainSummary:'domainSummaryBtn',instituteSummary:'instituteSummaryBtn',selection:'selectionBtn',summary:'summaryBtn',workspace:'workspaceBtn',ranking:'rankingBtn',admin:'adminBtn',users:'usersBtn',manageUsers:'manageUsersBtn',devPlanning:'devPlanningBtn',devApprovals:'devApprovalsBtn',devAllowed:'devAllowedBtn',devDevelopers:'devDevelopersBtn',devWork:'devWorkBtn',devDashboard:'devDashboardBtn',devRelease:'devReleaseBtn',assignments:'assignmentsBtn',experiments:'experimentsBtn',reviewers:'reviewerDashboardBtn',domain:'domainBtn',assistant:'assistantBtn'}[key]} disabled={busy} aria-current={activeView===key?'page':undefined} onClick={()=>navigate(key)}>{label}</button>;
  const sidebar=session&&user&&!loading&&!checking?<aside id="appSidebar">{user.roles?.length>1&&<label className="role-picker">Active Role<select id="roleSelector" value={user.role} disabled={busy} onChange={e=>switchRole(e.target.value)}>{user.roles.map(role=><option key={role}>{role}</option>)}</select></label>}<nav id="appNav" aria-label="Application pages">{tree.map(module=><div key={module.key} className="nav-module">
          <button type="button" className="nav-section" aria-expanded={!closed.includes(module.key)} onClick={()=>toggleModule(module.key)}>{module.label}</button>
          {!closed.includes(module.key)&&module.groups.map(group=><div key={group.label} className="nav-branch"><p className="nav-group-label">{group.label}</p><div className="nav-group">{group.items.map(navButton)}</div></div>)}
        </div>)}</nav><section id="sidebarFilters" aria-label="Filters"><button type="button" className="nav-filters-title" aria-expanded={!filtersClosed} aria-controls="sidebarFilterBody" onClick={()=>setFiltersClosed(filtersClosed?'':'1')}>Filters</button><div id="sidebarFilterBody" ref={setFilterSlot} className="sidebar-filter-body" hidden={!!filtersClosed}/></section></aside>:null;
  return <ViewStateContext.Provider value={identity+':'+activeView}><div id="appShell" className={user?.role==='Admin'?'admin-workspace':undefined}><header id="appHeader" className="topnav"><img src="/logo.png" alt="Virtual Labs logo" width="44" height="40"/><div className="brand-copy"><div className="nav-title">Virtual Labs Management Portal</div><p className="nav-sub">{session&&user?`${activeView?.startsWith('dev')?'Development Tracking':'Proposal Review'} · ${user.institute}${['Admin','PIC','Lab Developer'].includes(user.role)||!user.domain?'':` · ${user.domain}`}`:'Proposal Review'}</p></div>{session&&user&&<label className="topnav-search"><span className="sr-only">Search this page</span><input id="pageSearch" type="search" value={search} placeholder="Search this page" autoComplete="off" onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setSearch('');}}/>{search&&<button type="button" className="topnav-search-clear" aria-label="Clear search" onClick={()=>setSearch('')}>×</button>}</label>}{session&&user&&<div className="topnav-refresh"><button id="refreshBtn" type="button" className={`topnav-icon-button${loading?' spinning':''}`} aria-label="Refresh data" title="Refresh data" disabled={busy} onClick={()=>{if(canLeave()){discard();resetViewFilters();setRevision(n=>n+1);setView(['view','review'].includes(activeView)?returnView.current:activeView);}}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3A7 7 0 0 0 17.9 17"/></svg></button><span className="topnav-updated" aria-live="polite">{loading?'Updating…':`Updated ${updatedAgo}`}</span></div>}<div className="topnav-actions">{session&&user&&<div className="topnav-user"><div className="topnav-name">{user.name}</div><div className="nav-sub">{user.role}</div></div>}{session&&user&&<button className="utility compact" onClick={()=>setHelp('guide')}>{user.role==='Admin'?'Administrator':user.role} User Guide</button>}<button className="utility compact" onClick={()=>setHelp('help')}>Help</button>{session&&<button id="logoutBtn" className="utility compact" disabled={busy} onClick={logout}>Sign out</button>}</div></header><div id="appBody">{sidebar}<SearchContext.Provider value={search.trim()}><FilterSlot.Provider value={filterSlot}><main id="appMain" aria-busy={busy||loading||checking}>
    {help==='help'&&<Help onClose={()=>setHelp(false)}/>} {help==='guide'&&user&&<UserGuide user={user} onClose={()=>setHelp(false)}/>}{error&&<p id="error" className="message" role="alert">{error}</p>}{notice&&<p id="notice" className="message" role="status">{notice}</p>}{busy&&<p role="status" className="loading-indicator"><span className="loading-spinner" aria-hidden="true"/>Loading, please wait…</p>}
    {checking?<p role="status">Checking session…</p>:!session?<Login run={run} onSignedIn={signedIn} busy={busy}/>:loading||!user?<p role="status">Loading your workspace…</p>:<>
      {recovery&&recovery.email===session.email&&!dirty&&<section className="message"><p>Unsaved work is available from your previous session in this tab.</p><button className="compact" onClick={restore}>Restore unsaved work</button><button className="secondary compact" onClick={()=>setRecovery(null)}>Discard recovered work</button></section>}
      {activeView==='workspace'&&(user.role==='Assistant Reviewer'?<AssistantWorkspace app={app} {...actions}/>:<section id="dashboardPage"><div className="dashboard-intro"><h2 id="dashboardTitle">{user.name} Dashboard</h2><p className="muted">Select a card to see your proposals. Use Start Review to begin, Resume Draft to continue, or View Review to read a final submission.</p></div>{!!app.personal.completedByOthers&&<p>{app.personal.completedByOthers} assignments were completed by another reviewer.</p>}{!!app.personal.claimedByOthers&&<p>{app.personal.claimedByOthers} assignments are reserved by another reviewer’s draft.</p>}<Board board={{...app.personal,shared:app.domain.shared}} onShare={shareReviews} {...actions}/></section>)}
      {activeView==='domain'&&user.role==='LDC'&&<section id="domainPage"><div className="dashboard-intro"><h2>{app.domain.name} Dashboard</h2><p className="muted">Select Reviewed Proposals to see completion information and ranks, or Ranked Proposals to see saved ranks. To assign or change your own ranks, open My Rank Dashboard.</p></div><Board board={app.domain} onShare={shareReviews} scope="domain" {...actions}/></section>}
      {activeView==='assistant'&&user.role==='LDC'&&<AssistantInbox rows={app.assistantReviews} {...actions}/>}
      {activeView==='selection'&&user.role==='LDC'&&<SelectionDashboard sharedRows={app.domain.shared} onShare={shareReviews} user={user} revision={revision} onError={report} selectionEditor={{edits:selectionEdits,onChange:changeSelection,onSubmit:submitSelections}} {...actions}/>}
      {activeView==='selection'&&user.role==='Admin'&&<AdminSelectionDashboard onView={openReview} onDownload={download} revision={revision} onError={report} busy={busy}/>}
      {activeView==='reviewers'&&user.role==='Admin'&&<ReviewerDashboard revision={revision} onError={report} busy={busy}/>}
      {activeView==='summary'&&user.role==='PIC'&&<PicSummaryDashboard revision={revision} onError={report} busy={busy}/>}
      {activeView==='summary'&&user.role==='LDC'&&<LdcSummary user={user} revision={revision} onError={report} busy={busy}/>}
      {activeView==='summary'&&user.role==='Assistant Reviewer'&&<Summary revision={revision} onError={report} busy={busy}/>}
      {['domainSummary','instituteSummary'].includes(activeView)&&user.role==='Admin'&&<AdminSummary key={activeView} group={activeView==='domainSummary'?'domains':'institutes'} revision={revision} onError={report} busy={busy}/>}
      {activeView==='admin'&&isMonitor&&<Monitor user={user} revision={revision} onError={report} {...actions}/>}
      {activeView==='users'&&user.role==='Admin'&&<Directory key={activeView} kind={activeView} revision={revision} onError={report} busy={busy}/>}
      {user.role==='Admin'&&activeView==='manageUsers'&&<ManageUsers {...adminProps}/>}
      {user.role==='Admin'&&activeView==='assignments'&&<Assignments {...adminProps}/>}
      {user.role==='Admin'&&activeView==='experiments'&&<Experiments {...adminProps}/>}
      {activeView==='devPlanning'&&allowedViews.includes('devPlanning')&&<LabPlanning development={app.development} {...adminProps}/>}
      {activeView==='devApprovals'&&allowedViews.includes('devApprovals')&&<PlanApprovals development={app.development} {...adminProps}/>}
      {activeView==='devRelease'&&allowedViews.includes('devRelease')&&<Release {...adminProps}/>}
      {activeView==='devDashboard'&&allowedViews.includes('devDashboard')&&<DevDashboard development={app.development} {...adminProps}/>}
      {activeView==='devWork'&&developer&&<MyExperiments development={app.development} {...adminProps}/>}
      {activeView==='devDevelopers'&&allowedViews.includes('devDevelopers')&&<Developers development={app.development} {...adminProps}/>}
      {activeView==='devAllowed'&&allowedViews.includes('devAllowed')&&<AllowedLabs development={app.development} {...adminProps}/>}
      {activeView==='ranking'&&(isMonitor?<RankMonitor user={user} revision={revision} onError={report} {...actions}/>:user.role==='LDC'?<Ranking ownRows={app.personal.reviewed} sharedRows={app.domain.shared} onShare={shareReviews} revision={revision} onError={report} run={run} onDirty={onDirty} restored={rankRestore} {...actions}/>:null)}
      {activeView==='review'&&work&&<ReviewForm work={work} setWork={updateWork} run={run} user={user} onSaved={saved} onBack={()=>navigate(returnView.current)} busy={busy}/>}
      {activeView==='view'&&detail&&<ReviewView review={detail} user={user} onBack={()=>navigate(returnView.current)} onDownload={download} busy={busy}/>}
      {!!files.length&&<section className="card"><h2>Your Review Downloads</h2><p className="muted small">If automatic downloads were blocked, use these links.</p>{files.map(file=><p key={file.url}><a href={file.url} download={file.name}>{file.name}</a></p>)}</section>}
    </>}
    </main></FilterSlot.Provider></SearchContext.Provider></div>
    <footer id="appFooter">Virtual Labs · For assistance, email <a href="mailto:support@vlabs.ac.in">support@vlabs.ac.in</a> or <a href="mailto:manager.iitdelhi@gmail.com">manager.iitdelhi@gmail.com</a>.</footer>
  </div></ViewStateContext.Provider>;
}
