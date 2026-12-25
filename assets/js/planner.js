import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const $ = id => document.getElementById(id);
const categories = [['food','Alimentação'],['home','Casa'],['transport','Transporte'],['health','Saúde'],['education','Educação'],['leisure','Lazer'],['shopping','Compras'],['other','Outros']];
const priorities = {urgent:'Urgente',high:'Alta',normal:'Normal',low:'Baixa'};
const incomeTypes = {salary:{label:'Salário',category:'salary'},debt_received:{label:'Dívida recebida',category:'debt_received'},bonus:{label:'Prémio / bónus',category:'bonus'},extra_income:{label:'Rendimento extra',category:'extra_income'},other_income:{label:'Outra entrada',category:'other_income'}};
let user=null, month=new Date(new Date().getFullYear(),new Date().getMonth(),1), editingItemId=null;
let items=[], incomes=[], expenseTransactions=[], settings=null, paymentItem=null, currency='AOA', taskFilter='month';
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const monthStart=()=>iso(month), nextMonth=()=>iso(new Date(month.getFullYear(),month.getMonth()+1,1));
const money=n=>new Intl.NumberFormat('pt-PT',{style:'currency',currency,maximumFractionDigits:0}).format(Number(n||0));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateText=s=>s?new Intl.DateTimeFormat('pt-PT',{day:'2-digit',month:'short'}).format(new Date(`${s}T12:00:00`)):'Sem prazo';
const monthLabel=()=>new Intl.DateTimeFormat('pt-PT',{month:'long',year:'numeric'}).format(month);
const categoryLabel=k=>categories.find(x=>x[0]===k)?.[1]||'Outros';
function message(text,error=false){const el=$('plannerMessage');if(!el)return;el.textContent=text;el.classList.toggle('error',error);el.hidden=false;}
function hideForms(){['incomeEntryPanel','plannerFormPanel','lifeTaskFormPanel'].forEach(id=>{if($(id))$(id).hidden=true;});}
function showForm(id){const wasOpen=!$(id).hidden;hideForms();if(!wasOpen){$(id).hidden=false;$(id).scrollIntoView({behavior:'smooth',block:'nearest'});$(id).querySelector('input,select')?.focus();}}

async function load(){
 if(!user)return;
 const start=monthStart(),end=nextMonth();
 const [planRes,settingRes,profileRes]=await Promise.all([
  db.from('planner_items').select('*').eq('user_id',user.id).eq('month_start',start).order('due_date',{ascending:true,nullsFirst:false}).order('created_at',{ascending:true}),
  db.from('monthly_plan_settings').select('*').eq('user_id',user.id).eq('month_start',start).maybeSingle(),
  db.from('profiles').select('preferred_currency').eq('id',user.id).maybeSingle()
 ]);
 for(const r of [planRes,settingRes,profileRes])if(r.error)throw r.error;
 currency=profileRes.data?.preferred_currency||'AOA';
 const [incomeRes,expenseRes]=await Promise.all([
  db.from('transactions').select('id,title,category,notes,amount,currency,transaction_date').eq('user_id',user.id).eq('transaction_type','income').eq('currency',currency).gte('transaction_date',start).lt('transaction_date',end).order('transaction_date',{ascending:false}),
  db.from('transactions').select('id,title,amount,currency,transaction_date').eq('user_id',user.id).eq('transaction_type','expense').eq('currency',currency).gte('transaction_date',start).lt('transaction_date',end)
 ]);
 for(const r of [incomeRes,expenseRes])if(r.error)throw r.error;
 items=planRes.data||[];incomes=incomeRes.data||[];expenseTransactions=expenseRes.data||[];settings=settingRes.data||null;render();
}
function render(){
 $('plannerMonthLabel').textContent=monthLabel();if($('lifeTaskMonthLabel'))$('lifeTaskMonthLabel').textContent=monthLabel();
 const income=incomes.reduce((s,x)=>s+Number(x.amount),0),spent=expenseTransactions.reduce((s,x)=>s+Number(x.amount),0);
 const expenses=items.filter(x=>x.item_type==='expense'&&!['cancelled','deferred'].includes(x.status));
 const planned=expenses.reduce((s,x)=>s+Number(x.planned_amount||0),0);
 const unpaid=expenses.filter(x=>x.status!=='paid').reduce((s,x)=>s+Number(x.planned_amount||0),0);
 const cap=settings?.spending_limit==null?income:Number(settings.spending_limit);
 const spendable=cap-spent-unpaid,projected=income-spent-unpaid,commitment=spent+unpaid;
 $('planIncome').textContent=money(income);$('planBudget').textContent=money(cap);$('plannerLimitInput').value=settings?.spending_limit??'';
 $('planCommitted').textContent=money(planned);$('planSpent').textContent=money(spent);$('planAvailable').textContent=money(spendable);$('planRemaining').textContent=money(projected);
 $('planBudgetNote').textContent=settings?.spending_limit==null?'O limite acompanha as entradas deste mês.':'Limite mensal definido por ti.';
 $('planSpentNote').textContent=`${expenseTransactions.length} movimentos registados`;
 $('planAvailableNote').textContent=spendable<0?'O plano ultrapassa o limite.':'Depois das despesas pagas e reservadas.';
 $('planRemainingNote').textContent=projected<0?'As despesas ultrapassam as entradas.':'Previsão depois das despesas pagas e reservadas.';
 const pct=cap>0?Math.min(100,commitment/cap*100):0;
 $('planBudgetProgress').style.width=`${pct}%`;$('planBudgetProgress').classList.toggle('warning',pct>=85);$('planBudgetProgress').classList.toggle('danger',commitment>cap);
 $('planProgressLabel').textContent=cap?`${Math.round(pct)}% do limite já gasto ou reservado`:'Regista entradas ou define um limite mensal.';
 $('planExpenseList').innerHTML=expenses.map(expenseRow).join('')||'<div class="planner-empty">Ainda não existem despesas neste plano. Usa «Adicionar despesa» para começares.</div>';
 $('planExpenseCount').textContent=`${expenses.length} ${expenses.length===1?'despesa':'despesas'}`;
 $('planMonthSummary').textContent=spendable>=0?`Depois do que já pagaste e do que reservaste, ainda tens ${money(spendable)} disponíveis dentro do teu limite.`:`O teu plano ultrapassa o limite em ${money(Math.abs(spendable))}. Ajusta despesas ou aumenta o limite.`;
 $('planMonthSummary').classList.toggle('warning-text',spendable<0);
 $('incomeList').innerHTML=incomes.map(incomeRow).join('')||'<div class="planner-empty">Ainda não registaste entradas neste mês.</div>';
 $('incomeCount').textContent=`${incomes.length} ${incomes.length===1?'entrada':'entradas'}`;
 renderLifeTasks();
}
function expenseRow(x){
 const paid=x.status==='paid',overdue=Boolean(x.due_date&&x.due_date<iso(new Date())&&!paid);
 return `<article class="planner-row expense-row ${paid?'is-done':''}"><label class="planner-check"><input type="checkbox" data-paid="${x.id}" ${paid?'checked':''} aria-label="Marcar ${esc(x.title)} como pago"><span></span></label><div class="expense-name"><strong title="${esc(x.title)}">${esc(x.title)}</strong><small>${categoryLabel(x.category)}</small></div><span class="expense-date">${dateText(x.due_date)}</span><span class="priority priority-${x.priority}">${priorities[x.priority]||'Normal'}</span><span class="expense-status ${paid?'paid-tag':'pending-tag'}">${paid?'Pago':'Por pagar'}${overdue?' · Atrasado':''}</span><div class="planner-row-amount"><strong>${money(x.planned_amount)}</strong>${paid&&Number(x.actual_amount)!==Number(x.planned_amount)?`<small>Pago ${money(x.actual_amount)}</small>`:''}</div><div class="planner-row-actions"><button type="button" data-edit-plan="${x.id}" title="Editar" aria-label="Editar ${esc(x.title)}" ${paid?'disabled':''}>✎</button><button type="button" data-roll="${x.id}" title="Passar para o próximo mês" aria-label="Adiar ${esc(x.title)}" ${paid?'disabled':''}>↪</button><button type="button" data-delete="${x.id}" title="Eliminar" aria-label="Eliminar ${esc(x.title)}">×</button></div></article>`;
}
function incomeRow(x){
 const label=incomeTypes[x.category]?.label||'Entrada';
 return `<article class="income-row"><span class="income-row-icon">↗</span><div class="income-row-main"><strong>${esc(x.title)}</strong><small>${label} · ${dateText(x.transaction_date)}</small></div><strong class="income-row-value">+ ${money(x.amount)}</strong></article>`;
}
function renderLifeTasks(){
 const tasks=items.filter(x=>x.item_type==='task'&&!['cancelled','deferred'].includes(x.status));
 const today=iso(new Date()),day=new Date(`${today}T12:00:00`),weekStart=new Date(day);weekStart.setDate(day.getDate()-((day.getDay()+6)%7));const weekEnd=new Date(weekStart);weekEnd.setDate(weekStart.getDate()+6);
 const visible=tasks.filter(x=>{if(taskFilter==='today')return x.due_date===today;if(taskFilter==='week'){if(!x.due_date)return false;const d=new Date(`${x.due_date}T12:00:00`);return d>=weekStart&&d<=weekEnd;}if(taskFilter==='daily'||taskFilter==='weekly'||taskFilter==='monthly')return (x.repeat_frequency||'once')===taskFilter;return true;});
 $('lifeTaskList').innerHTML=visible.map(taskRow).join('')||'<div class="planner-empty">Não há tarefas nesta vista. Adiciona uma tarefa ou escolhe outro período.</div>';
 $('lifeTaskCount').textContent=`${tasks.filter(x=>x.status!=='completed').length} por concluir`;
 $('lifeTaskFilters').querySelectorAll('[data-task-filter]').forEach(b=>b.classList.toggle('selected',b.dataset.taskFilter===taskFilter));
}
function taskRow(x){
 const done=x.status==='completed',overdue=Boolean(x.due_date&&x.due_date<iso(new Date())&&!done),freq={once:'Única',daily:'Diária',weekly:'Semanal',monthly:'Mensal'}[x.repeat_frequency||'once'];
 return `<article class="planner-row life-task-row ${done?'is-done':''}"><label class="planner-check"><input type="checkbox" data-task="${x.id}" ${done?'checked':''} ${done&&['daily','weekly','monthly'].includes(x.repeat_frequency)?'disabled':''} aria-label="Concluir ${esc(x.title)}"><span></span></label><div class="expense-name"><strong title="${esc(x.title)}">${esc(x.title)}</strong><small>${freq}${x.carry_forward?' · Transitada':''}</small></div><span class="expense-date">${dateText(x.due_date)}</span><span class="priority priority-${x.priority}">${priorities[x.priority]||'Normal'}</span><span class="expense-status ${done?'paid-tag':'pending-tag'}">${done?'Concluída':overdue?'Atrasada':'Por fazer'}</span><div class="planner-row-actions"><button type="button" data-edit-task="${x.id}" title="Editar" aria-label="Editar ${esc(x.title)}" ${done?'disabled':''}>✎</button><button type="button" data-roll="${x.id}" title="Adiar para o próximo mês" aria-label="Adiar ${esc(x.title)}" ${done?'disabled':''}>↪</button><button type="button" data-delete="${x.id}" title="Eliminar" aria-label="Eliminar ${esc(x.title)}">×</button></div></article>`;
}
function resetExpenseForm(){editingItemId=null;$('plannerForm').reset();$('plannerDue').value=monthStart();$('plannerSubmit').textContent='Guardar despesa';$('cancelPlannerEdit').hidden=true;}
async function addExpense(e){
 e.preventDefault();const title=$('plannerTitle').value.trim(),amount=Number($('plannerAmount').value);
 if(!title||!Number.isFinite(amount)||amount<=0){message('Indica uma descrição e um valor válido.',true);return;}
 const row={user_id:user.id,item_type:'expense',title,category:$('plannerCategory').value,planned_amount:amount,due_date:$('plannerDue').value||null,priority:$('plannerPriority').value,month_start:monthStart(),notes:$('plannerNotes').value.trim()||null,updated_at:new Date().toISOString()};
 const wasEditing=Boolean(editingItemId);
 const result=editingItemId?await db.from('planner_items').update(row).eq('id',editingItemId).eq('user_id',user.id):await db.from('planner_items').insert({...row,status:'planned',actual_amount:null,carry_forward:false,repeat_frequency:'once'});
 if(result.error){message(`Não foi possível guardar: ${result.error.message}`,true);return;}
 resetExpenseForm();$('plannerFormPanel').hidden=true;message(wasEditing?'Despesa actualizada.':'Despesa adicionada ao plano.');await load();
}
function editExpense(id){const x=items.find(i=>i.id===id);if(!x||x.item_type!=='expense'||x.status==='paid')return;editingItemId=id;$('plannerTitle').value=x.title;$('plannerAmount').value=x.planned_amount;$('plannerCategory').value=x.category||'other';$('plannerDue').value=x.due_date||'';$('plannerPriority').value=x.priority||'normal';$('plannerNotes').value=x.notes||'';$('plannerSubmit').textContent='Guardar alterações';$('cancelPlannerEdit').hidden=false;$('plannerFormPanel').hidden=false;$('plannerFormPanel').scrollIntoView({behavior:'smooth',block:'center'});$('plannerTitle').focus();}
async function addIncome(e){
 e.preventDefault();const type=$('incomeType').value,amount=Number($('incomeAmount').value),custom=$('incomeSource').value.trim(),date=$('incomeDate').value||iso(new Date());
 if(!Number.isFinite(amount)||amount<=0){message('Introduz um valor de entrada superior a zero.',true);return;}
 const meta=incomeTypes[type],title=custom||(meta?.label||'Outra entrada');
 const payload={user_id:user.id,title,category:meta?.category||'other_income',transaction_type:'income',amount,currency,transaction_date:date,notes:custom?`Origem: ${meta?.label||'Outra entrada'}.`:null};
 const {error}=await db.from('transactions').insert(payload);if(error){message(`Não foi possível registar a entrada: ${error.message}`,true);return;}
 $('incomeForm').reset();$('incomeDate').value=iso(new Date());$('incomeEntryPanel').hidden=true;message('Entrada registada e adicionada aos teus movimentos.');window.dispatchEvent(new Event('finora:data-changed'));await load();
}
function togglePayment(item){paymentItem=item;const check=document.querySelector(`[data-paid="${item.id}"]`);if(check)check.checked=false;$('paymentTitle').textContent=`Confirmar pagamento: ${item.title}`;$('paymentAmount').value=Number(item.planned_amount||0);$('paymentDate').value=iso(new Date());$('paymentPanel').hidden=false;$('paymentPanel').scrollIntoView({behavior:'smooth',block:'center'});$('paymentAmount').focus();}
async function savePayment(e){
 e.preventDefault();if(!paymentItem)return;const amount=Number($('paymentAmount').value),date=$('paymentDate').value;if(!date||!Number.isFinite(amount)||amount<=0){message('Confirma o valor e a data do pagamento.',true);return;}
 const transactionId=crypto.randomUUID(),transaction={id:transactionId,user_id:user.id,title:paymentItem.title,category:paymentItem.category||'other',transaction_type:'expense',amount,currency,transaction_date:date,notes:'Registado a partir do plano mensal da Finora.'};
 const {error:txError}=await db.from('transactions').insert(transaction);if(txError){message(`Não foi possível registar o pagamento: ${txError.message}`,true);return;}
 const {error:planError}=await db.from('planner_items').update({status:'paid',actual_amount:amount,linked_transaction_id:transactionId,updated_at:new Date().toISOString()}).eq('id',paymentItem.id).eq('user_id',user.id);
 if(planError){await db.from('transactions').delete().eq('id',transactionId).eq('user_id',user.id);message(`Não foi possível actualizar o plano; o movimento foi revertido. ${planError.message}`,true);return;}
 $('paymentPanel').hidden=true;paymentItem=null;message('Pagamento registado e movimento adicionado automaticamente.');window.dispatchEvent(new Event('finora:data-changed'));await load();
}
async function unpay(item){if(!confirm('Reabrir esta despesa e remover o movimento associado?'))return;if(item.linked_transaction_id){const {error}=await db.from('transactions').delete().eq('id',item.linked_transaction_id).eq('user_id',user.id);if(error){message(error.message,true);return;}}const {error}=await db.from('planner_items').update({status:'planned',actual_amount:null,linked_transaction_id:null,updated_at:new Date().toISOString()}).eq('id',item.id).eq('user_id',user.id);if(error)message(error.message,true);else{window.dispatchEvent(new Event('finora:data-changed'));await load();}}
async function rollover(id){const item=items.find(x=>x.id===id);if(!item||item.status==='paid'||item.status==='completed')return;const due=item.due_date?new Date(`${item.due_date}T12:00:00`):null;let newDue=null;if(due){const next=new Date(month.getFullYear(),month.getMonth()+1,Math.min(due.getDate(),new Date(month.getFullYear(),month.getMonth()+2,0).getDate()));newDue=iso(next);}const {error}=await db.from('planner_items').update({month_start:nextMonth(),due_date:newDue,status:'planned',carry_forward:true,updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',user.id);if(error)message(error.message,true);else{message('Item transferido para o próximo mês.');await load();}}
async function removeItem(id){const item=items.find(x=>x.id===id);if(!item||!confirm('Eliminar este item?'))return;if(item.linked_transaction_id){message('Reabre a despesa antes de a eliminar.',true);return;}const {error}=await db.from('planner_items').delete().eq('id',id).eq('user_id',user.id);if(error)message(error.message,true);else await load();}
async function saveLimit(){const value=$('plannerLimitInput').value.trim(),limit=value===''?null:Number(value);if(limit!==null&&(!Number.isFinite(limit)||limit<=0)){message('O limite deve ser superior a zero.',true);return;}const {error}=await db.from('monthly_plan_settings').upsert({user_id:user.id,month_start:monthStart(),spending_limit:limit,updated_at:new Date().toISOString()},{onConflict:'user_id,month_start'});if(error){message(error.message,true);return;}message('Limite mensal actualizado.');await load();}
function addTaskFormReset(){$('lifeTaskForm').reset();$('lifeTaskDue').value=iso(new Date());$('lifeTaskSubmit').textContent='Guardar tarefa';$('cancelLifeTaskEdit').hidden=true;$('lifeTaskForm').dataset.editId='';}
async function addLifeTask(e){
 e.preventDefault();const title=$('lifeTaskTitle').value.trim(),due=$('lifeTaskDue').value||iso(new Date()),frequency=$('lifeTaskFrequency').value,id=$('lifeTaskForm').dataset.editId;
 if(!title){message('Escreve o que precisas de fazer.',true);return;}
 const dueDate=new Date(`${due}T12:00:00`),taskMonth=iso(new Date(dueDate.getFullYear(),dueDate.getMonth(),1));
 month=new Date(dueDate.getFullYear(),dueDate.getMonth(),1);
 const row={user_id:user.id,item_type:'task',title,category:null,planned_amount:0,due_date:due,priority:$('lifeTaskPriority').value,repeat_frequency:frequency,month_start:taskMonth,notes:$('lifeTaskNotes').value.trim()||null,updated_at:new Date().toISOString()};
 const result=id?await db.from('planner_items').update(row).eq('id',id).eq('user_id',user.id):await db.from('planner_items').insert({...row,status:'planned',actual_amount:null,carry_forward:false});
 if(result.error){message(`Não foi possível guardar a tarefa: ${result.error.message}`,true);return;}
 addTaskFormReset();$('lifeTaskFormPanel').hidden=true;message(id?'Tarefa actualizada.':'Tarefa adicionada à tua agenda.');await load();
}
function editTask(id){const x=items.find(i=>i.id===id);if(!x||x.item_type!=='task'||x.status==='completed')return;$('lifeTaskForm').dataset.editId=id;$('lifeTaskTitle').value=x.title;$('lifeTaskDue').value=x.due_date||iso(new Date());$('lifeTaskFrequency').value=x.repeat_frequency||'once';$('lifeTaskPriority').value=x.priority||'normal';$('lifeTaskNotes').value=x.notes||'';$('lifeTaskSubmit').textContent='Guardar alterações';$('cancelLifeTaskEdit').hidden=false;$('lifeTaskFormPanel').hidden=false;$('lifeTaskFormPanel').scrollIntoView({behavior:'smooth',block:'center'});$('lifeTaskTitle').focus();}
function addDays(date,days){const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+days);return iso(d);}
function addMonths(date,months){const d=new Date(`${date}T12:00:00`),day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+months);const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(day,last));return iso(d);}
async function toggleTask(id,done){const task=items.find(x=>x.id===id);if(!task)return;const {error}=await db.from('planner_items').update({status:done?'completed':'planned',updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',user.id);if(error){message(error.message,true);return;}if(done&&['daily','weekly','monthly'].includes(task.repeat_frequency)){const nextDue=task.repeat_frequency==='daily'?addDays(task.due_date||iso(new Date()),1):task.repeat_frequency==='weekly'?addDays(task.due_date||iso(new Date()),7):addMonths(task.due_date||iso(new Date()),1);const d=new Date(`${nextDue}T12:00:00`);const {error:nextError}=await db.from('planner_items').insert({user_id:user.id,item_type:'task',title:task.title,category:null,planned_amount:0,actual_amount:null,due_date:nextDue,priority:task.priority,repeat_frequency:task.repeat_frequency,month_start:iso(new Date(d.getFullYear(),d.getMonth(),1)),status:'planned',carry_forward:true,notes:task.notes||null});if(nextError)message(`Tarefa concluída, mas não foi possível criar a próxima ocorrência: ${nextError.message}`,true);}await load();}
function bind(){
 $('plannerForm').addEventListener('submit',addExpense);$('incomeForm').addEventListener('submit',addIncome);$('lifeTaskForm').addEventListener('submit',addLifeTask);$('paymentPanel').addEventListener('submit',savePayment);
 $('addIncomeButton').onclick=()=>showForm('incomeEntryPanel');$('addExpenseButton').onclick=()=>showForm('plannerFormPanel');$('addLifeTaskButton').onclick=()=>showForm('lifeTaskFormPanel');
 $('cancelPlannerEdit').onclick=()=>{resetExpenseForm();$('plannerFormPanel').hidden=true;};$('cancelIncomeEntry').onclick=()=>{$('incomeEntryPanel').hidden=true;};$('cancelLifeTaskEdit').onclick=()=>{addTaskFormReset();$('lifeTaskFormPanel').hidden=true;};$('cancelPayment').onclick=()=>{$('paymentPanel').hidden=true;paymentItem=null;};$('savePlannerLimit').onclick=saveLimit;
 $('plannerPrev').onclick=async()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);$('plannerDue').value=monthStart();await load();};$('plannerNext').onclick=async()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);$('plannerDue').value=monthStart();await load();};
 $('lifeTaskPrev').onclick=async()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);await load();};$('lifeTaskNext').onclick=async()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);await load();};
 $('lifeTaskFilters').addEventListener('click',e=>{const b=e.target.closest('[data-task-filter]');if(!b)return;taskFilter=b.dataset.taskFilter;renderLifeTasks();});
 $('incomeType').addEventListener('change',()=>{$('incomeSource').placeholder=({salary:'Ex.: Salário de Dezembro',debt_received:'Ex.: Empréstimo devolvido pelo João',bonus:'Ex.: Bónus de desempenho',extra_income:'Ex.: Trabalho freelance, venda de um artigo',other_income:'Indica de onde veio o dinheiro'})[$('incomeType').value];});
 document.addEventListener('change',e=>{if(e.target.matches('[data-task]'))void toggleTask(e.target.dataset.task,e.target.checked);if(e.target.matches('[data-paid]')){const item=items.find(x=>x.id===e.target.dataset.paid);if(!item)return;if(e.target.checked)togglePayment(item);else void unpay(item);}});
 document.addEventListener('click',e=>{const edit=e.target.closest('[data-edit-plan]'),roll=e.target.closest('[data-roll]'),del=e.target.closest('[data-delete]'),taskEdit=e.target.closest('[data-edit-task]');if(edit)editExpense(edit.dataset.editPlan);if(taskEdit)editTask(taskEdit.dataset.editTask);if(roll)void rollover(roll.dataset.roll);if(del)void removeItem(del.dataset.delete);});
 $('plannerDue').value=monthStart();$('incomeDate').value=iso(new Date());$('lifeTaskDue').value=iso(new Date());
}
async function activate(session){user=session?.user||null;if(!user){items=[];$('plannerArea').hidden=true;return;}$('plannerArea').hidden=false;try{await load();}catch(error){message(`Não foi possível carregar o plano: ${error.message}`,true);}}
function init(){bind();window.addEventListener('finora:transactions-changed',()=>{if(user)void load().catch(e=>message(e.message,true));});window.addEventListener('finora:auth-changed',e=>void activate(e.detail?.user?{user:e.detail.user}:null));db.auth.getSession().then(({data})=>activate(data.session));db.auth.onAuthStateChange((_event,session)=>{if(session?.user?.id!==user?.id)void activate(session);});}
init();
