import { createDomain } from './domain.js';
import { reviewPdf } from './pdf.js';
import { PortalError } from './errors.js';
import { ADMIN_READS, ADMIN_WRITES, adminAction } from './admin.js';
import { DEVELOPMENT_READS, DEVELOPMENT_WRITES, developmentAction, developmentAccess, developerInitialData } from './development.js';
import { sendEmail } from './email.js';
export const DATA_SHEETS=['Proposals','Users','Completed Reviews','Draft Reviews'];
export const WRITE_ACTIONS=new Set(['saveReviewSharing','saveProposalSelections','saveDraft','submitToLdc','submitReview','autoRankProposals','saveRankJustification','saveRankings']);
export const READ_ACTIONS=new Set(['getSummaryData','getInitialData','getProposal','getReview','downloadReview','getAdminProposals','getAdminUsers','getAdminData','getAssistantReview','getRankingData','getAdminRankings']);
export class Portal {
  constructor(settings,data,auth,mailer=sendEmail){Object.assign(this,{settings,data,auth,mailer});}
  registeredUser(email) { return this.data.registeredUser(email); }
  // Admin management and Development Tracking work on the tables directly.
  async direct(handler,write,action,args,session) {
    if(write && this.settings.readOnly)throw new PortalError('Saving is paused for maintenance. Your changes have not been saved; please keep this page open and try again later.',503);
    try{return await handler(this.data,action,args,session);}
    catch(error){
      if(error instanceof PortalError || !write)throw error;
      console.error('DATABASE_WRITE_FAILED',{code:error.code,message:error.message});
      throw new PortalError('Could not save the change. Refresh and check before retrying.',503);
    }
  }
  async execute(action,args,session) {
    if(ADMIN_READS.has(action)||ADMIN_WRITES.has(action))return this.direct(adminAction,ADMIN_WRITES.has(action),action,args,session);
    if(DEVELOPMENT_READS.has(action)||DEVELOPMENT_WRITES.has(action))return this.direct(developmentAction,DEVELOPMENT_WRITES.has(action),action,args,session);
    // A Lab Developer works only in Development Tracking.
    if(session?.activeRole==='Lab Developer'){
      if(action==='getInitialData')return developerInitialData(this.data,session);
      throw new PortalError('This page is not available to a Lab Developer.',403);
    }
    if(!READ_ACTIONS.has(action)&&!WRITE_ACTIONS.has(action))throw new PortalError('Invalid portal action.');
    if(args.length>2 || (args[1]!=null && (typeof args[1]!=='object'||Array.isArray(args[1]))) && WRITE_ACTIONS.has(action))throw new PortalError('Invalid action arguments.');
    const write=WRITE_ACTIONS.has(action),emails=[];
    if(write && this.settings.readOnly)throw new PortalError('Saving is paused for maintenance. Your changes have not been saved; please keep this page open and try again later.',503);
    // The rules in domain.js run on a copy of the data read in the same database transaction.
    // A read can never write; a save is written back before the transaction commits.
    const run=db=>{
      const domain=createDomain(db,session,{assertWritable:()=>{if(!write)throw new Error('Unexpected write during read');},onEmail:message=>emails.push(message)});
      domain.currentUser();
      try{return domain[action]('cookie',...args.slice(1));}
      catch(error){throw new PortalError(error.message,/AUTH_REQUIRED:/.test(error.message)?401:/ADMIN_REQUIRED:|not assigned|not available|Only |access is/.test(error.message)?403:400);}
    };
    let result;
    try{result=await this.data.withSnapshot(session,DATA_SHEETS,write,run);}
    catch(error){
      if(error instanceof PortalError || !write)throw error;
      // Any failure rolls the whole save back, so nothing was saved.
      console.error('DATABASE_WRITE_FAILED',{code:error.code,message:error.message});
      throw new PortalError('Could not save the change. Refresh and check your saved work before retrying.',503);
    }
    if(action==='downloadReview')result=await reviewPdf(result);
    // Tells the app whether to show Development Tracking, and in which role.
    if(action==='getInitialData'&&result){
      result.development=await developmentAccess(this.data,session);
      // Someone who also develops labs can switch to that role.
      if(result.user&&this.data.actingRoles&&(await this.data.actingRoles(session.email)).includes('Lab Developer'))result.user.roles=[...result.user.roles,'Lab Developer'];
    }
    if(emails.length && result && !result.alreadySaved) {
      result.emailSent=false;result.emailSkipped=!this.settings.mailRelayUrl;
      if(this.settings.mailRelayUrl && this.settings.mailRelaySecret) {
        try {
          await this.mailer(this.settings,emails[0],`review-${result.reviewId}`);
          result.emailSent=true;
        }catch{result.emailSent=false;}
      }
    }
    return result;
  }
}
