import {test,expect} from '@playwright/test';
async function login(page,email){await page.request.post('/__test/clear-limits');await page.goto('/');await page.locator('#email').fill(email);await page.locator('#sendBtn').click();await expect(page.locator('#otpForm')).toBeVisible();const {code}=await(await page.request.get('/__test/mailbox?email='+encodeURIComponent(email))).json();await page.locator('#otp').fill(code);await page.locator('#verifyBtn').click();await expect(page.locator('#appNav')).toBeVisible();}

test('a PIC plans chosen experiments of a selected lab and submits them for approval',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'ldc@example.com');
 // As LDC there is no Development Tracking; as PIC there is.
 await expect(page.locator('#devPlanningBtn')).toHaveCount(0);
 await page.locator('#roleSelector').selectOption('PIC');await expect(page.locator('#devPlanningBtn')).toBeVisible();
 await expect(page.locator('#appNav .nav-section').nth(1)).toHaveText('Development Tracking');
 await page.locator('#devPlanningBtn').click();
 const labs=page.getByRole('table',{name:'Labs',exact:true});await expect(labs).toContainText('A_P1');await expect(labs).not.toContainText('A_P2');
 await expect(labs.locator('tr',{hasText:'A_P1'})).toContainText('Not planned');
 await page.screenshot({path:'test-results/dev-lab-list.png',fullPage:true});
 await labs.locator('tr',{hasText:'A_P1'}).getByRole('button',{name:'Plan'}).click();
 await expect(page.locator('#submitPlanBtn')).toBeDisabled();
 const table=page.getByRole('table',{name:'Experiments',exact:true});
 await table.getByRole('checkbox',{name:'Include EXP-0001'}).check();await table.getByRole('checkbox',{name:'Include EXP-0002'}).check();
 await table.getByRole('combobox',{name:'Financial year for EXP-0002'}).selectOption('2027-28');
 await table.getByLabel('Planned start for EXP-0001').fill('2026-12-15');
 await page.locator('#saveDraftBtn').click();await expect(page.locator('#notice')).toContainText('Draft plan saved for A_P1');
 await expect(table.getByRole('checkbox',{name:'Include EXP-0002'})).toBeChecked();await expect(table.getByRole('combobox',{name:'Financial year for EXP-0002'})).toHaveValue('2027-28');
 // Whole lab picks every experiment; the summary counts them per year.
 await page.getByLabel('Whole lab').check();await expect(table.getByRole('checkbox',{name:'Include EXP-0003'})).toBeChecked();
 await page.screenshot({path:'test-results/dev-lab-plan.png',fullPage:true});
 await page.locator('#submitPlanBtn').click();await expect(page.locator('#submitPlanDialog')).toContainText('2 in 2026-27, 1 in 2027-28');
 await page.locator('#confirmSubmitPlanBtn').click();await expect(page.locator('#notice')).toContainText('sent for Admin approval');
 await expect(page.locator('#waitingApproval')).toBeVisible();await expect(table.getByRole('checkbox',{name:'Include EXP-0001'})).toBeDisabled();
 await page.locator('#backToLabsBtn').click();await expect(labs.locator('tr',{hasText:'A_P1'})).toContainText('Waiting for approval');
});

test('an Admin sees every institute\'s labs; other roles see no Development Tracking',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'admin@example.com');
 await page.locator('#devPlanningBtn').click();
 const labs=page.getByRole('table',{name:'Labs',exact:true});await expect(labs).toContainText('A_P1');await expect(labs).not.toContainText('A_P2');
 await page.getByLabel('Show labs that were not selected').check();await expect(labs.locator('tr',{hasText:'A_P2'})).toContainText('Not selected');
 await labs.locator('tr',{hasText:'A_P2'}).getByRole('button',{name:'View'}).click();await expect(page.locator('#labPlanPage')).toContainText('must allow it into development');
 await page.locator('#logoutBtn').click();await login(page,'other@example.com');await expect(page.locator('#devPlanningBtn')).toHaveCount(0);
});

test('an Admin returns a plan, the PIC resubmits it, the Admin approves it; a non-selected lab is allowed in',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'ldc@example.com');await page.locator('#roleSelector').selectOption('PIC');
 await page.locator('#devPlanningBtn').click();await page.getByRole('table',{name:'Labs',exact:true}).locator('tbody tr',{hasText:'A_P1'}).getByRole('button',{name:'Plan',exact:true}).click();
 await page.getByLabel('Whole lab').check();await page.locator('#submitPlanBtn').click();await page.locator('#confirmSubmitPlanBtn').click();await expect(page.locator('#waitingApproval')).toBeVisible();
 await page.locator('#logoutBtn').click();await login(page,'admin@example.com');
 await expect(page.locator('#devApprovalsBtn')).toBeVisible();await page.locator('#devApprovalsBtn').click();
 const plans=page.getByRole('table',{name:'Plans waiting for approval',exact:true});await expect(plans).toContainText('A_P1');await expect(plans).toContainText('3 in 2026-27');
 await page.screenshot({path:'test-results/dev-approvals.png',fullPage:true});
 await plans.getByRole('button',{name:'Review'}).click();await page.locator('#returnPlanBtn').click();
 await expect(page.locator('#confirmReturnBtn')).toBeDisabled();await page.locator('#returnRemarks').fill('Move Thevenin to 2027-28');
 await page.screenshot({path:'test-results/dev-plan-review.png'});
 await page.locator('#confirmReturnBtn').click();await expect(page.locator('#notice')).toContainText('returned to the PIC');await expect(page.locator('#noPlansWaiting')).toBeVisible();
 await page.locator('#logoutBtn').click();await login(page,'ldc@example.com');await page.locator('#roleSelector').selectOption('PIC');
 // The page reopens the lab the PIC was working on.
 await page.locator('#devPlanningBtn').click();
 await expect(page.locator('#returnedRemarks')).toContainText('Move Thevenin to 2027-28');
 await page.getByRole('combobox',{name:'Financial year for EXP-0003'}).selectOption('2027-28');await page.locator('#submitPlanBtn').click();await page.locator('#confirmSubmitPlanBtn').click();
 await expect(page.locator('#waitingApproval')).toBeVisible();
 await page.locator('#logoutBtn').click();await login(page,'admin@example.com');await page.locator('#devApprovalsBtn').click();
 await page.getByRole('table',{name:'Plans waiting for approval',exact:true}).getByRole('button',{name:'Review'}).click();await page.locator('#approvePlanBtn').click();
 await expect(page.locator('#notice')).toContainText('approved: 3 experiments planned');
 await page.locator('#devPlanningBtn').click();await expect(page.getByRole('table',{name:'Labs',exact:true}).locator('tr',{hasText:'A_P1'})).toContainText('Planned');
 // Allow the non-selected lab.
 await page.locator('#devAllowedBtn').click();await page.locator('#allowLabSelect').selectOption('A_P2');await page.locator('#allowLabReason').fill('Requested by the ministry');
 await page.locator('#allowLabBtn').click();await expect(page.locator('#notice')).toContainText('A_P2 can now be planned');
 await expect(page.getByRole('table',{name:'Allowed labs',exact:true})).toContainText('Requested by the ministry');
 await page.screenshot({path:'test-results/dev-allowed.png',fullPage:true});
 // The approval switch.
 await page.locator('#devApprovalsBtn').click();await page.locator('#approvalSwitchBtn').click();await page.locator('#confirmApprovalOffBtn').click();
 await expect(page.locator('#notice')).toContainText('take effect as soon as');await expect(page.locator('#approvalSwitchBtn')).toHaveText('Switch approval on');
 await page.locator('#devPlanningBtn').click();await page.getByLabel('Show labs that were not selected').check();
 await expect(page.getByRole('table',{name:'Labs',exact:true}).locator('tr',{hasText:'A_P2'})).toContainText('Allowed by Admin');
});

test('a PIC gives a new person Lab Developer access and assigns them to a planned experiment',async({page,request})=>{
 await request.post('/__test/reset?development=true');await login(page,'admin@example.com');
 await page.locator('#devApprovalsBtn').click();await page.locator('#approvalSwitchBtn').click();await page.locator('#confirmApprovalOffBtn').click();await expect(page.locator('#approvalSwitchBtn')).toHaveText('Switch approval on');
 await page.locator('#logoutBtn').click();await login(page,'ldc@example.com');await page.locator('#roleSelector').selectOption('PIC');
 await page.locator('#devDevelopersBtn').click();
 await page.locator('#developerName').fill('Asha Rao');await page.locator('#developerEmail').fill('asha@example.com');await page.locator('#addDeveloperBtn').click();
 await expect(page.locator('#notice')).toContainText('Asha Rao now has Lab Developer access');
 await expect(page.getByRole('table',{name:'Lab Developers',exact:true})).toContainText('asha@example.com');
 await page.screenshot({path:'test-results/dev-developers.png',fullPage:true});
 await page.locator('#devPlanningBtn').click();await page.getByRole('table',{name:'Labs',exact:true}).locator('tbody tr',{hasText:'A_P1'}).getByRole('button',{name:'Plan',exact:true}).click();
 await expect(page.locator('#labDevelopers')).toHaveCount(0);
 await page.getByLabel('Include EXP-0001').check();await page.locator('#submitPlanBtn').click();await page.locator('#confirmSubmitPlanBtn').click();
 await expect(page.locator('#notice')).toContainText('is in effect');
 const assign=page.getByRole('table',{name:'Developer assignments',exact:true});
 await assign.getByRole('combobox',{name:'Developer for EXP-0001'}).selectOption({label:'Asha Rao'});await assign.getByLabel('Team for EXP-0001').fill('Circuits team');
 await assign.getByRole('button',{name:'Save'}).click();await expect(page.locator('#notice')).toContainText('EXP-0001 is assigned to Asha Rao');
 await expect(assign.getByRole('combobox',{name:'Developer for EXP-0001'})).toHaveValue(/.+/);
 await page.screenshot({path:'test-results/dev-assign.png',fullPage:true});
 // A developer with work cannot lose access until it is reassigned.
 await page.locator('#devDevelopersBtn').click();await page.getByRole('table',{name:'Lab Developers',exact:true}).locator('tr',{hasText:'Asha Rao'}).getByRole('button',{name:'Remove access'}).click();
 await expect(page.locator('#removeDeveloperDialog')).toContainText('still assigned to 1 experiment');await expect(page.locator('#confirmRemoveDeveloperBtn')).toHaveCount(0);
});
