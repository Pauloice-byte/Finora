import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const $ = (id) => document.getElementById(id);
const categories = [
  ['food','Alimentação'],['home','Casa'],['transport','Transporte'],['health','Saúde'],
  ['education','Educação'],['leisure','Lazer'],['shopping','Compras'],['other','Outros']
];
const priorities = { urgent: 'Urgente', high: 'Alta', normal: 'Normal', low: 'Baixa' };
let user = null, month = new Date(new Date().getFullYear(), new Date().getMonth(), 1), editingItemId = null;
let items = [], incomes = [], expenseTransactions = [], settings = null, paymentItem = null, currency = 'AOA';
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const monthStart = () => iso(month);
const nextMonth = () => iso(new Date(month.getFullYear(), month.getMonth()+1, 1));
const money = n => new Intl.NumberFormat('pt-PT',{style:'currency',currency,maximumFractionDigits:0}).format(Number(n||0));
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateText = s => s ? new Intl.DateTimeFormat('pt-PT',{day:'2-digit',month:'short'}).format(new Date(`${s}T12:00:00`)) : 'Sem prazo';

function message(text, error=false){ const el=$('plannerMessage'); if(!el)return; el.textContent=text; el.classList.toggle('error',error); el.hidden=false; }
function categoryOptions(){ return categories.map(([v,l])=>`<option value="${v}">${l}</option>`).join(''); }
function monthLabel(){ return new Intl.DateTimeFormat('pt-PT',{month:'long',year:'numeric'}).format(month); }

async function load(){
  if(!user)return;
  const start=monthStart(), end=nextMonth();
  const [planRes,settingRes,profileRes]=await Promise.all([
    db.from('planner_items').select('*').eq('user_id',user.id).eq('month_start',start).order('due_date',{ascending:true,nullsFirst:false}).order('created_at',{ascending:true}),
    db.from('monthly_plan_settings').select('*').eq('user_id',user.id).eq('month_start',start).maybeSingle(),
    db.from('profiles').select('preferred_currency').eq('id',user.id).maybeSingle()
  ]);
  for(const r of [planRes,settingRes,profileRes]) if(r.error) throw r.error;
  currency=profileRes.data?.preferred_currency||'AOA';
  const [incomeRes,expenseRes]=await Promise.all([
    db.from('transactions').select('amount,currency,transaction_date').eq('user_id',user.id).eq('transaction_type','income').eq('currency',currency).gte('transaction_date',start).lt('transaction_date',end),
    db.from('transactions').select('amount,currency,transaction_date').eq('user_id',user.id).eq('transaction_type','expense').eq('currency',currency).gte('transaction_date',start).lt('transaction_date',end)
  ]);
  for(const r of [incomeRes,expenseRes]) if(r.error) throw r.error;
  items=planRes.data||[]; incomes=incomeRes.data||[]; expenseTransactions=expenseRes.data||[]; settings=settingRes.data||null;
  render();
}
function render(){
  $('plannerMonthLabel').textContent=monthLabel();
  const income=incomes.reduce((s,x)=>s+Number(x.amount),0);
  const planned=items.filter(x=>x.item_type==='expense'&&!['cancelled','deferred'].includes(x.status)).reduce((s,x)=>s+Number(x.planned_amount||0),0);
  const paid=items.filter(x=>x.item_type==='expense'&&x.status==='paid').reduce((s,x)=>s+Number(x.actual_amount??x.planned_amount??0),0);
  const spent=expenseTransactions.reduce((s,x)=>s+Number(x.amount),0);
  const cap=settings?.spending_limit==null?income:Number(settings.spending_limit);
  const projected=income-planned, cash=income-spent;
  $('planIncome').textContent=money(income); $('planBudget').textContent=money(cap); $('plannerLimitInput').value=settings?.spending_limit??'';
  $('planCommitted').textContent=money(planned); $('planRemaining').textContent=money(projected);
  $('planSpent').textContent=money(spent); $('planCashRemaining').textContent=money(cash);
  $('planBudgetNote').textContent=settings?.spending_limit==null?'O limite acompanha as entradas registadas neste mês.':'Limite mensal definido por ti.';
  const pct=cap>0?Math.min(100,planned/cap*100):0;
  $('planBudgetProgress').style.width=`${pct}%`;
  $('planBudgetProgress').classList.toggle('warning',pct>=85);
  $('planBudgetProgress').classList.toggle('danger',pct>100);
  $('planProgressLabel').textContent=cap?`${Math.round(pct)}% do limite comprometido`:'Regista as tuas entradas ou define um limite mensal.';
  const expenses=items.filter(x=>x.item_type==='expense'&&!['cancelled','deferred'].includes(x.status));
  const tasks=items.filter(x=>x.item_type==='task'&&!['cancelled','deferred'].includes(x.status));
  $('planExpenseList').innerHTML=expenses.map(expenseRow).join('')||'<div class="planner-empty">Ainda não planeaste despesas. Adiciona a primeira para começares.</div>';
  $('planTaskList').innerHTML=tasks.map(taskRow).join('')||'<div class="planner-empty">Sem tarefas neste mês. Podes começar por adicionar uma.</div>';
  const openTasks=tasks.filter(x=>x.status!=='completed').length;
  $('planTaskCount').textContent=`${openTasks} por concluir`;
  $('planExpenseCount').textContent=`${expenses.length} despesas planeadas`;
  $('planMonthSummary').textContent=projected>=0?`Depois de reservares o valor de todas as despesas planeadas, a previsão é que fiques com ${money(projected)}.`:`O plano ultrapassa as entradas registadas em ${money(Math.abs(projected))}. Revê os valores ou ajusta as prioridades.`;
  $('planMonthSummary').classList.toggle('warning-text',projected<0);
}
function expenseRow(x){
  const paid=x.status==='paid', overdue=Boolean(x.due_date&&x.due_date<iso(new Date())&&!paid);
  return `<article class="planner-row ${paid?'is-done':''}"><label class="planner-check"><input type="checkbox" data-paid="${x.id}" ${paid?'checked':''} aria-label="Marcar ${esc(x.title)} como pago"><span></span></label><div class="planner-row-main"><strong>${esc(x.title)}</strong><small>${categories.find(c=>c[0]===x.category)?.[1]||'Outros'} · Prazo: ${dateText(x.due_date)}</small><div class="planner-tags"><span class="priority priority-${x.priority}">${priorities[x.priority]||'Normal'}</span>${x.carry_forward?'<span class="carry-tag">Transitada</span>':''}${overdue?'<span class="overdue-tag">Atrasado</span>':''}${paid?'<span class="paid-tag">Pago</span>':'<span class="pending-tag">Por pagar</span>'}</div></div><div class="planner-row-amount"><strong>${money(x.planned_amount)}</strong>${paid?`<small>Pago: ${money(x.actual_amount??x.planned_amount)}</small>`:''}</div><div class="planner-row-actions"><button type="button" data-edit-plan="${x.id}" title="Editar" ${paid?'disabled':''}>✎</button><button type="button" data-roll="${x.id}" title="Passar para o próximo mês" ${paid?'disabled':''}>↪</button><button type="button" data-delete="${x.id}" title="Eliminar">×</button></div></article>`;
}
function taskRow(x){
  const done=x.status==='completed', overdue=Boolean(x.due_date&&x.due_date<iso(new Date())&&!done);
  return `<article class="planner-row task-row ${done?'is-done':''}"><label class="planner-check"><input type="checkbox" data-task="${x.id}" ${done?'checked':''} aria-label="Concluir ${esc(x.title)}"><span></span></label><div class="planner-row-main"><strong>${esc(x.title)}</strong><small>Prazo: ${dateText(x.due_date)}</small><div class="planner-tags"><span class="priority priority-${x.priority}">${priorities[x.priority]||'Normal'}</span>${x.carry_forward?'<span class="carry-tag">Transitada</span>':''}${overdue?'<span class="overdue-tag">Atrasada</span>':''}${done?'<span class="paid-tag">Concluída</span>':'<span class="pending-tag">Por fazer</span>'}</div></div><div class="planner-row-actions"><button type="button" data-edit-plan="${x.id}" title="Editar" ${done?'disabled':''}>✎</button><button type="button" data-roll="${x.id}" title="Passar para o próximo mês" ${done?'disabled':''}>↪</button><button type="button" data-delete="${x.id}" title="Eliminar">×</button></div></article>`;
}
async function addItem(e){
  e.preventDefault();
  const type=$('plannerType').value, title=$('plannerTitle').value.trim(), amount=Number($('plannerAmount').value||0);
  if(!title){message('Escreve uma descrição para este item.',true);return;}
  if(type==='expense'&&(!Number.isFinite(amount)||amount<=0)){message('Introduz um valor válido para a despesa.',true);return;}
  const wasEditing=Boolean(editingItemId);
  const row={user_id:user.id,item_type:type,title,category:type==='expense'?$('plannerCategory').value:null,planned_amount:type==='expense'?amount:0,due_date:$('plannerDue').value||null,priority:$('plannerPriority').value,month_start:monthStart(),notes:$('plannerNotes').value.trim()||null,updated_at:new Date().toISOString()};
  const result=editingItemId?await db.from('planner_items').update(row).eq('id',editingItemId).eq('user_id',user.id):await db.from('planner_items').insert({...row,status:'planned',actual_amount:null,carry_forward:false});
  if(result.error){message(`Não foi possível guardar: ${result.error.message}`,true);return;}
  cancelEdit();message(wasEditing?'Item actualizado.':'Item adicionado ao teu plano.'); await load();
}
function toggleTypeFields(){const expense=$('plannerType').value==='expense';$('plannerExpenseFields').hidden=!expense;$('plannerCategoryField').hidden=!expense;$('plannerAmount').required=expense;}
function editItem(id){const x=items.find(item=>item.id===id);if(!x||x.status==='paid'||x.status==='completed')return;editingItemId=id;$('plannerType').value=x.item_type;$('plannerTitle').value=x.title;$('plannerAmount').value=x.planned_amount||'';$('plannerCategory').value=x.category||'other';$('plannerDue').value=x.due_date||'';$('plannerPriority').value=x.priority||'normal';$('plannerNotes').value=x.notes||'';toggleTypeFields();$('plannerSubmit').textContent='Guardar alterações';$('cancelPlannerEdit').hidden=false;$('plannerForm').scrollIntoView({behavior:'smooth',block:'center'});$('plannerTitle').focus();}
function cancelEdit(){editingItemId=null;$('plannerForm').reset();$('plannerDue').value=monthStart();$('plannerSubmit').textContent='＋ Adicionar ao plano';$('cancelPlannerEdit').hidden=true;toggleTypeFields();}
async function toggleTask(id,done){const {error}=await db.from('planner_items').update({status:done?'completed':'planned',updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',user.id);if(error)message(error.message,true);else await load();}
function openPayment(item){paymentItem=item;const check=document.querySelector(`[data-paid="${item.id}"]`);if(check)check.checked=false;$('paymentTitle').textContent=`Confirmar pagamento: ${item.title}`;$('paymentAmount').value=Number(item.planned_amount||0);$('paymentDate').value=iso(new Date());$('paymentPanel').hidden=false;$('paymentAmount').focus();}
async function savePayment(e){e.preventDefault();if(!paymentItem)return;const amount=Number($('paymentAmount').value), paymentDate=$('paymentDate').value;if(!paymentDate){message('Indica a data do pagamento.',true);return;}if(!Number.isFinite(amount)||amount<=0){message('Introduz um valor pago válido.',true);return;}
  const transactionId=crypto.randomUUID();
  const transaction={id:transactionId,user_id:user.id,title:paymentItem.title,category:paymentItem.category||'other',transaction_type:'expense',amount,currency,transaction_date:paymentDate,notes:'Registado a partir do plano mensal da Finora.'};
  const {error:txError}=await db.from('transactions').insert(transaction);
  if(txError){message(`Não foi possível registar o pagamento: ${txError.message}`,true);return;}
  const {error:planError}=await db.from('planner_items').update({status:'paid',actual_amount:amount,linked_transaction_id:transactionId,updated_at:new Date().toISOString()}).eq('id',paymentItem.id).eq('user_id',user.id);
  if(planError){await db.from('transactions').delete().eq('id',transactionId).eq('user_id',user.id);message(`Não foi possível actualizar o plano; o movimento foi revertido. Tenta novamente. Erro: ${planError.message}`,true);return;}
  $('paymentPanel').hidden=true;paymentItem=null;message('Pagamento registado e movimento adicionado automaticamente.');window.dispatchEvent(new Event('finora:data-changed'));await load();
}
async function unpay(item){if(!confirm('Queres reabrir esta despesa? O movimento associado também será removido.'))return;
  if(item.linked_transaction_id){const {error}=await db.from('transactions').delete().eq('id',item.linked_transaction_id).eq('user_id',user.id);if(error){message(error.message,true);return;}}
  const {error}=await db.from('planner_items').update({status:'planned',actual_amount:null,linked_transaction_id:null,updated_at:new Date().toISOString()}).eq('id',item.id).eq('user_id',user.id);
  if(error)message(error.message,true);else{window.dispatchEvent(new Event('finora:data-changed'));await load();}
}
async function rollover(id){const item=items.find(x=>x.id===id);if(!item)return;const due=item.due_date?new Date(`${item.due_date}T12:00:00`):null;let newDue=null;if(due){const next=new Date(month.getFullYear(),month.getMonth()+1,Math.min(due.getDate(),new Date(month.getFullYear(),month.getMonth()+2,0).getDate()));newDue=iso(next);}
  const {error}=await db.from('planner_items').update({month_start:nextMonth(),due_date:newDue,status:'planned',carry_forward:true,updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',user.id);
  if(error)message(error.message,true);else{message('Item transferido para o próximo mês.');await load();}
}
async function removeItem(id){if(!confirm('Eliminar este item do plano?'))return;const item=items.find(x=>x.id===id);if(item?.linked_transaction_id){message('Este pagamento já está associado a um movimento. Reabre a despesa antes de a eliminar.',true);return;}const {error}=await db.from('planner_items').delete().eq('id',id).eq('user_id',user.id);if(error)message(error.message,true);else await load();}
async function saveLimit(){const value=$('plannerLimitInput').value.trim();const limit=value===''?null:Number(value);if(limit!==null&&(!Number.isFinite(limit)||limit<=0)){message('O limite deve ser superior a zero.',true);return;}
  const payload={user_id:user.id,month_start:monthStart(),spending_limit:limit,updated_at:new Date().toISOString()};
  const {error}=await db.from('monthly_plan_settings').upsert(payload,{onConflict:'user_id,month_start'});
  if(error){message(error.message,true);return;}message('Limite mensal actualizado.');await load();
}
function bind(){
  $('plannerForm').addEventListener('submit',addItem);$('plannerType').addEventListener('change',toggleTypeFields);$('cancelPlannerEdit').onclick=cancelEdit;$('paymentPanel').addEventListener('submit',savePayment);
  $('cancelPayment').onclick=()=>{$('paymentPanel').hidden=true;paymentItem=null;};$('savePlannerLimit').onclick=saveLimit;
  $('plannerPrev').onclick=async()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);$('plannerDue').value=monthStart();await load();};
  $('plannerNext').onclick=async()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);$('plannerDue').value=monthStart();await load();};
  document.addEventListener('change',e=>{if(e.target.matches('[data-task]'))void toggleTask(e.target.dataset.task,e.target.checked);if(e.target.matches('[data-paid]')){const item=items.find(x=>x.id===e.target.dataset.paid);if(!item)return;if(e.target.checked)openPayment(item);else void unpay(item);}});
  document.addEventListener('click',e=>{const edit=e.target.closest('[data-edit-plan]'),roll=e.target.closest('[data-roll]'),del=e.target.closest('[data-delete]');if(edit)editItem(edit.dataset.editPlan);if(roll)void rollover(roll.dataset.roll);if(del)void removeItem(del.dataset.delete);});
  $('plannerDue').value=monthStart();toggleTypeFields();
}
async function activate(session){user=session?.user||null;if(!user){items=[];$('plannerArea').hidden=true;return;}$('plannerArea').hidden=false;try{await load();}catch(error){message(`Não foi possível carregar o plano: ${error.message}`,true);}}
function init(){bind();window.addEventListener('finora:transactions-changed',()=>{if(user)void load().catch(error=>message(error.message,true));});window.addEventListener('finora:auth-changed',e=>void activate(e.detail?.user?{user:e.detail.user}:null));db.auth.getSession().then(({data})=>activate(data.session));db.auth.onAuthStateChange((_event,session)=>{if(session?.user?.id!==user?.id)void activate(session);});}
init();
