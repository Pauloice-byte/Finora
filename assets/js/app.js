import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const money = (value, currency = state.settings.currency) => new Intl.NumberFormat('pt-PT', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(value || 0));
const today = new Date();
const iso = (date) => { const d=new Date(date); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const monthNames = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const categories = { salary:{label:'Salário',icon:'💼'}, debt_received:{label:'Dívida recebida',icon:'↗'}, bonus:{label:'Prémio / bónus',icon:'✦'}, extra_income:{label:'Rendimento extra',icon:'✳'}, other_income:{label:'Outra entrada',icon:'＋'}, food:{label:'Alimentação',icon:'🥑'}, transport:{label:'Transporte',icon:'🚕'}, home:{label:'Casa',icon:'⌂'}, health:{label:'Saúde',icon:'✚'}, leisure:{label:'Lazer',icon:'☼'}, shopping:{label:'Compras',icon:'◇'}, education:{label:'Educação',icon:'▤'}, other:{label:'Outros',icon:'·'}, freelance:{label:'Trabalho extra',icon:'✳'} };

let state = loadState();
let supabase = null;
let currentUser = null;
let chart = null;
let activeFilter = 'all';
let calendarDate = new Date(today.getFullYear(),today.getMonth(),1);
let modalKind = null;
let editingTransactionId = null;
let editingBudgetId = null;

function loadState(){ return {transactions:[],budgets:[],goals:[],notes:[],events:[],settings:{currency:'AOA',frequency:'weekly',theme:localStorage.getItem('finora-theme')||'light',language:'pt'}}; }
async function saveState(){ if(!currentUser || !supabase) return; await persistState(); }
async function persistState(){
 const uid=currentUser.id, currency=state.settings.currency||'AOA';
 const jobs=[];
 jobs.push(supabase.from('profiles').update({preferred_currency:currency,preferred_language:state.settings.language||'pt',advice_frequency:state.settings.frequency||'weekly',updated_at:new Date().toISOString()}).eq('id',uid));
 const tables=[
  ['transactions',state.transactions.map(t=>({id:t.id,user_id:uid,title:t.title,category:t.category,transaction_type:t.type,amount:t.amount,currency:t.currency||currency,transaction_date:t.date,notes:t.notes||null}))],
  ['budgets',state.budgets.map(b=>({id:b.id,user_id:uid,category:b.category,monthly_limit:b.limit,currency:b.currency||currency,month_start:b.monthStart||iso(new Date(today.getFullYear(),today.getMonth(),1))}))],
  ['savings_goals',state.goals.map(g=>({id:g.id,user_id:uid,title:g.title,target_amount:g.target,current_amount:g.saved,currency:g.currency||currency,target_date:g.due||null}))],
  ['calendar_events',state.events.map(e=>({id:e.id,user_id:uid,title:e.title,event_date:e.date,event_time:e.time||null,details:e.details||null}))]
 ];
 for(const [table,rows] of tables) if(rows.length) jobs.push(supabase.from(table).upsert(rows,{onConflict:'id'}));
 const results=await Promise.all(jobs);const failure=results.find(r=>r.error);if(failure)throw failure.error;
}
async function loadCloudState(){
 const uid=currentUser.id;
 const names=['profiles','transactions','budgets','savings_goals','notes','calendar_events'];
 const results=await Promise.all(names.map(name=>{let q=supabase.from(name).select('*').eq(name==='profiles'?'id':'user_id',uid);if(name==='budgets')q=q.eq('month_start',iso(new Date(today.getFullYear(),today.getMonth(),1)));return q;}));
 const failure=results.find(r=>r.error);if(failure)throw failure.error;
 const [profiles,tx,bu,go,no,ev]=results.map(r=>r.data||[]);
 const profile=profiles[0]||{};
 state={settings:{currency:profile.preferred_currency||'AOA',language:profile.preferred_language||'pt',frequency:profile.advice_frequency||'weekly',theme:localStorage.getItem('finora-theme')||'light'},
  transactions:tx.map(x=>({id:x.id,title:x.title,category:x.category,type:x.transaction_type,amount:Number(x.amount),date:x.transaction_date,currency:x.currency,notes:x.notes||''})),
  budgets:bu.map(x=>({id:x.id,category:x.category,limit:Number(x.monthly_limit),spent:0,currency:x.currency,monthStart:x.month_start})),
  goals:go.map(x=>({id:x.id,title:x.title,target:Number(x.target_amount),saved:Number(x.current_amount),due:x.target_date||iso(today),icon:'◎',currency:x.currency})),
  notes:no.map(x=>({id:x.id,title:x.title,body:x.body,date:(x.updated_at||x.created_at||today.toISOString()).slice(0,10)})),
  events:ev.map(x=>({id:x.id,title:x.title,date:x.event_date,time:x.event_time||''}))};
 state.budgets.forEach(b=>{const month=b.monthStart.slice(0,7);b.spent=state.transactions.filter(t=>t.type==='expense'&&t.category===b.category&&t.date.slice(0,7)===month).reduce((sum,t)=>sum+t.amount,0);});
 document.getElementById('currencySetting').value=state.settings.currency;
 document.getElementById('adviceFrequency').value=state.settings.frequency;
 document.getElementById('languageSetting').value=state.settings.language;
 applyTheme(state.settings.theme);render();
}
function refreshBudgetSpending(){state.budgets.forEach(b=>{const month=(b.monthStart||iso(new Date(today.getFullYear(),today.getMonth(),1))).slice(0,7);b.spent=state.transactions.filter(t=>t.type==='expense'&&t.category===b.category&&String(t.date||'').slice(0,7)===month).reduce((sum,t)=>sum+Number(t.amount),0);});}
function totals(){ const monthKey=iso(new Date(today.getFullYear(),today.getMonth(),1)).slice(0,7); const current=state.transactions.filter(t=>String(t.date||'').slice(0,7)===monthKey&&(t.currency||state.settings.currency)===state.settings.currency); const income=current.filter(t=>t.type==='income').reduce((s,t)=>s+Number(t.amount),0); const expense=current.filter(t=>t.type==='expense').reduce((s,t)=>s+Number(t.amount),0); return {income,expense,balance:income-expense,savings:income?Math.max(0,(income-expense)/income*100):0}; }
function esc(value=''){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function dateLabel(date){return new Intl.DateTimeFormat('pt-PT',{day:'2-digit',month:'short'}).format(new Date(date+'T12:00:00'));}
function toast(message){const el=document.getElementById('toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2600);}
function render(){if(!currentUser)return;refreshBudgetSpending();renderHeader();renderOverview();renderTransactions();renderBudgets();renderGoals();renderCalendar();renderNotes();renderInsights();renderLessons();}
function renderHeader(){document.getElementById('todayLabel').textContent=new Intl.DateTimeFormat('pt-PT',{day:'numeric',month:'short'}).format(today);document.getElementById('greeting').textContent=new Intl.DateTimeFormat('pt-PT',{weekday:'long',day:'numeric',month:'long'}).format(today).toLocaleUpperCase('pt-PT');}
function renderOverview(){const t=totals();document.getElementById('balanceValue').textContent=money(t.balance);document.getElementById('incomeValue').textContent=money(t.income);document.getElementById('expenseValue').textContent=money(t.expense);document.getElementById('savingsValue').textContent=t.savings.toLocaleString('pt-PT',{maximumFractionDigits:1})+'%';
  document.getElementById('budgetPreview').innerHTML=state.budgets.slice(0,4).map(b=>{const c=categories[b.category]||categories.other,p=Math.min(100,b.spent/b.limit*100);return `<div><div class="budget-line-top"><span class="budget-name"><i class="budget-emoji">${c.icon}</i>${c.label}</span><span class="budget-numbers">${money(b.spent)} / ${money(b.limit)}</span></div><div class="progress-track"><div class="progress-fill ${p>85?'warning':''}" style="width:${p}%"></div></div><div class="budget-foot">${Math.max(0,100-p).toFixed(0)}% disponível</div></div>`}).join('');
  const sorted=[...state.transactions].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);document.getElementById('recentTransactions').innerHTML=sorted.map(transactionRow).join('')||'<div class="empty-state">Ainda não existem movimentos.</div>';drawChart();}
function transactionRow(t){const c=categories[t.category]||categories.other;return `<div class="transaction-row"><span class="transaction-icon">${c.icon}</span><span class="transaction-info"><strong>${esc(t.title)}</strong><small>${c.label} · ${dateLabel(t.date)}</small></span><span class="transaction-amount ${t.type}">${t.type==='income'?'+':'−'} ${money(t.amount)}</span></div>`;}
function drawChart(){const canvas=document.getElementById('cashflowChart');if(!canvas)return;const ctx=canvas.getContext('2d');const months=Number(document.getElementById('chartPeriod')?.value||6);const labels=[],income=[],expense=[];for(let i=months-1;i>=0;i--){const d=new Date(today.getFullYear(),today.getMonth()-i,1);labels.push(monthNames[d.getMonth()].slice(0,3));const tx=state.transactions.filter(t=>{const td=new Date(t.date+'T12:00:00');return (t.currency||state.settings.currency)===state.settings.currency&&td.getMonth()===d.getMonth()&&td.getFullYear()===d.getFullYear()});income.push(tx.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0));expense.push(tx.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0));}
  if(chart)chart.destroy();if(window.Chart){chart=new Chart(ctx,{type:'bar',data:{labels,datasets:[{label:'Entradas',data:income,backgroundColor:'#75a886',borderRadius:5,barPercentage:.55,categoryPercentage:.65},{label:'Saídas',data:expense,backgroundColor:'#e6b18d',borderRadius:5,barPercentage:.55,categoryPercentage:.65}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${money(c.raw)}`}}},scales:{x:{grid:{display:false},border:{display:false},ticks:{color:'#8c988f',font:{size:9}}},y:{grid:{color:'#eef1ed'},border:{display:false},ticks:{color:'#9aa49c',font:{size:8},callback:v=>v>=1000?(v/1000)+'k':v}}}}});}else{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#8b968e';ctx.font='12px sans-serif';ctx.fillText('O gráfico ficará disponível quando a biblioteca for carregada.',10,30);}}
function renderTransactions(){const q=(document.getElementById('transactionSearch')?.value||'').toLowerCase();const list=[...state.transactions].filter(t=>(activeFilter==='all'||t.type===activeFilter)&&`${t.title} ${categories[t.category]?.label||''}`.toLowerCase().includes(q)).sort((a,b)=>b.date.localeCompare(a.date));document.getElementById('transactionTable').innerHTML=list.map(t=>`<tr><td>${esc(t.title)}</td><td>${categories[t.category]?.label||'Outros'}</td><td>${dateLabel(t.date)}</td><td><span class="type-badge ${t.type}">${t.type==='income'?'Entrada':'Saída'}</span></td><td class="align-right"><strong>${t.type==='income'?'+':'−'} ${money(t.amount)}</strong></td><td class="align-right table-actions"><button type="button" data-edit-tx="${t.id}" aria-label="Editar ${esc(t.title)}">Editar</button><button type="button" data-delete-tx="${t.id}" aria-label="Eliminar ${esc(t.title)}">Eliminar</button></td></tr>`).join('');document.getElementById('transactionEmpty').classList.toggle('hidden',list.length>0);}
function renderBudgets(){const total=state.budgets.reduce((s,b)=>s+b.limit,0),spent=state.budgets.reduce((s,b)=>s+b.spent,0),p=total?Math.round(spent/total*100):0;document.getElementById('budgetTotal').textContent=money(total);document.getElementById('budgetRemaining').textContent=`${money(spent)} utilizados · ${money(Math.max(0,total-spent))} ainda disponíveis no conjunto de categorias.`;document.getElementById('budgetRing').style.background=`conic-gradient(#c8e2a7 0 ${Math.min(100,p)}%,#ffffff24 ${Math.min(100,p)}% 100%)`;document.getElementById('budgetRingText').textContent=p+'%';document.getElementById('allBudgets').innerHTML=state.budgets.map(b=>{const c=categories[b.category]||categories.other,pct=b.limit?b.spent/b.limit*100:0,over=b.spent>b.limit;return `<article class="panel budget-detail ${over?'budget-over':''}"><div class="budget-line-top"><span class="budget-name"><i class="budget-emoji">${c.icon}</i>${c.label}</span><span class="budget-numbers">${Math.round(pct)}% ${over?'— limite ultrapassado':pct>=80?'— atenção: perto do limite':'utilizado'}</span></div><h3>${money(b.spent)} <span style="font-size:11px;color:#96a198;font-weight:500">de ${money(b.limit)}</span></h3><p>${over?`Ultrapassaste em ${money(b.spent-b.limit)}`:`Ainda podes gastar ${money(b.limit-b.spent)}`}</p><div class="progress-track" style="margin-top:13px"><div class="progress-fill ${pct>=80?'warning':''}" style="width:${Math.min(100,pct)}%"></div></div><div class="budget-card-actions"><button class="quiet-link" data-budget-edit="${b.id}">Editar limite</button><button class="quiet-link" data-budget-delete="${b.id}">Eliminar</button></div></article>`}).join('')||'<div class="panel empty-state">Ainda não definiste limites por categoria. Cria um para alimentação, transporte ou outra despesa que queiras controlar.</div>';}
function renderGoals(){document.getElementById('goalGrid').innerHTML=state.goals.map(g=>{const p=Math.min(100,g.saved/g.target*100);return `<article class="goal-card"><div class="goal-icon">${g.icon||'◎'}</div><h3>${esc(g.title)}</h3><p>Objectivo de poupança</p><div class="goal-amounts"><strong>${money(g.saved)}</strong><span>de ${money(g.target)}</span></div><div class="progress-track"><div class="progress-fill" style="width:${p}%"></div></div><div class="goal-date">${Math.round(p)}% alcançado · Meta: ${dateLabel(g.due)}</div></article>`}).join('')||'<div class="panel">Ainda não criaste objectivos.</div>';}
function renderCalendar(){const y=calendarDate.getFullYear(),m=calendarDate.getMonth(),first=new Date(y,m,1),last=new Date(y,m+1,0),offset=(first.getDay()+6)%7;document.getElementById('calendarMonth').textContent=monthNames[m]+' '+y;const names=['SEG','TER','QUA','QUI','SEX','SÁB','DOM'];let html=names.map(n=>`<div class="calendar-day-name">${n}</div>`).join('');const prevLast=new Date(y,m,0).getDate();for(let i=0;i<42;i++){let day,cls='',date;if(i<offset){day=prevLast-offset+i+1;cls='muted';date=iso(new Date(y,m-1,day));}else if(i>=offset+last.getDate()){day=i-offset-last.getDate()+1;cls='muted';date=iso(new Date(y,m+1,day));}else{day=i-offset+1;date=iso(new Date(y,m,day));if(date===iso(today))cls='today';}if(state.events.some(e=>e.date===date))cls+=' has-event';html+=`<div class="calendar-day ${cls}" data-date="${date}">${day}</div>`;}document.getElementById('calendarGrid').innerHTML=html;}
function renderNotes(){document.getElementById('notesGrid').innerHTML=state.notes.map(n=>`<article class="note-card"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><small>Actualizada a ${dateLabel(n.date)}</small></article>`).join('')||'<div class="panel">Ainda não tens notas.</div>';}
function renderInsights(){const t=totals(),rate=t.income?Math.round(t.expense/t.income*100):0;document.getElementById('insightSummary').innerHTML=`<article class="insight-metric"><span>Taxa de despesas</span><strong>${rate}%</strong></article><article class="insight-metric"><span>Saldo do período</span><strong>${money(t.balance)}</strong></article><article class="insight-metric"><span>Objectivos activos</span><strong>${state.goals.length}</strong></article>`;const expenseBy={};state.transactions.filter(x=>x.type==='expense'&&(x.currency||state.settings.currency)===state.settings.currency&&String(x.date||'').slice(0,7)===iso(new Date(today.getFullYear(),today.getMonth(),1)).slice(0,7)).forEach(x=>expenseBy[x.category]=(expenseBy[x.category]||0)+x.amount);const total=Object.values(expenseBy).reduce((a,b)=>a+b,0)||1;document.getElementById('categoryBreakdown').innerHTML=Object.entries(expenseBy).sort((a,b)=>b[1]-a[1]).map(([key,val])=>`<div class="category-item"><span class="cat-icon">${categories[key]?.icon||'·'}</span><div><strong>${categories[key]?.label||'Outros'}</strong><small>${(val/total*100).toFixed(0)}% das saídas</small></div><b>${money(val)}</b></div>`).join('')||'<p class="page-subtitle">Regista movimentos para veres a distribuição.</p>';const top=Object.entries(expenseBy).sort((a,b)=>b[1]-a[1])[0];let advice=[{tag:'HÁBITO',title:'Dá um nome ao teu objectivo.',body:'Uma meta concreta torna mais fácil decidir quanto guardar e acompanhar o progresso.'},{tag:'ORÇAMENTO',title:'Planeia antes de gastar.',body:'Define um limite para as despesas variáveis no início do mês e revê-o semanalmente.'}];if(top)advice.unshift({tag:'OBSERVAÇÃO',title:`A categoria ${categories[top[0]]?.label||'Outros'} tem maior peso.`,body:`Representa ${(top[1]/total*100).toFixed(0)}% das tuas saídas registadas. Revê os próximos gastos desta categoria e procura uma pequena melhoria possível.`});document.getElementById('adviceCards').innerHTML=advice.map(a=>`<article class="advice-card"><span>${a.tag}</span><h3>${a.title}</h3><p>${a.body}</p></article>`).join('');}
const lessons=[['Reserva','🛟','Fundo de emergência','Uma poupança separada para imprevistos, como uma avaria ou uma despesa médica.'],['Planeamento','▤','Orçamento','Um plano que distribui o dinheiro disponível pelas necessidades, desejos e objectivos.'],['Poupança','◎','Juros compostos','Quando os juros que ganhas também começam a gerar juros ao longo do tempo.'],['Dia-a-dia','↔','Fluxo de caixa','A diferença entre o dinheiro que entra e o dinheiro que sai num período.'],['Património','⌂','Activo e passivo','Um activo é algo que possuis com valor; um passivo representa uma obrigação ou dívida.'],['Preços','↗','Inflação','Quando os preços sobem de forma geral, o mesmo dinheiro compra menos.']];
function renderLessons(){document.getElementById('lessonGrid').innerHTML=lessons.map((l,i)=>`<article class="lesson-card"><span class="lesson-icon">${l[1]}</span><h3>${l[2]}</h3><p>${l[3]}</p><small>LIÇÃO ${String(i+1).padStart(2,'0')} · 2 MIN</small></article>`).join('');}
function navigate(view){document.querySelectorAll('.page-view').forEach(p=>p.classList.toggle('active',p.id===`view-${view}`));document.querySelectorAll('.nav-item[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));const active=document.querySelector(`.nav-item[data-view="${view}"]`);document.getElementById('pageCrumb').textContent=active?.innerText.trim()||({settings:'Preferências',admin:'Administração'}[view]||'Finora');document.getElementById('sidebar').classList.remove('open');window.scrollTo({top:0,behavior:'smooth'});}
function openModal(kind, recordId=null){modalKind=kind;editingTransactionId=kind==='transaction'?recordId:null;const fields=document.getElementById('modalFields'),title=document.getElementById('modalTitle'),eyebrow=document.getElementById('modalEyebrow'),submit=document.getElementById('submitModal');document.getElementById('formError').textContent='';const incomeCategoryKeys=new Set(['salary','debt_received','bonus','extra_income','other_income']);const categoryOptionsFor=type=>Object.entries(categories).filter(([k])=>type==='income'?incomeCategoryKeys.has(k):!incomeCategoryKeys.has(k)).map(([k,c])=>`<option value="${k}">${c.label}</option>`).join('');const categoryOptions=categoryOptionsFor('expense');let html='';if(kind==='transaction'){const existing=recordId?state.transactions.find(x=>x.id===recordId):null;title.textContent=existing?'Editar movimento':'Novo movimento';eyebrow.textContent=existing?'ACTUALIZA O TEU REGISTO':'REGISTA UMA ENTRADA OU SAÍDA';submit.textContent=existing?'Guardar alterações':'Guardar movimento';html=`<div class="form-grid"><div class="form-field"><label for="txType">Tipo</label><select id="txType"><option value="expense">Saída · Gastei dinheiro</option><option value="income">Entrada · Recebi dinheiro</option></select></div><div class="form-field"><label for="txAmount">Valor</label><input id="txAmount" type="number" min="1" step="1" placeholder="Ex.: 15000" value="${existing?.amount??''}" required></div><div class="form-field full"><label for="txTitle">Descrição</label><input id="txTitle" maxlength="90" placeholder="Ex.: Compras do mês" value="${esc(existing?.title||'')}" required></div><div class="form-field"><label for="txCategory">Categoria</label><select id="txCategory">${categoryOptionsFor(existing?.type||'expense')}</select></div><div class="form-field"><label for="txDate">Data</label><input id="txDate" type="date" value="${existing?.date||iso(today)}" required></div></div>`; if(existing){document.getElementById('txType').value=existing.type;document.getElementById('txCategory').value=existing.category;}}else if(kind==='budget'){const existing=recordId?state.budgets.find(x=>x.id===recordId):null;editingBudgetId=existing?.id||null;title.textContent=existing?'Editar limite':'Novo limite por categoria';eyebrow.textContent='CONTROLA UMA CATEGORIA';submit.textContent=existing?'Guardar alterações':'Criar limite';html=`<div class="form-field"><label for="budgetCategory">Categoria</label><select id="budgetCategory">${categoryOptions}</select></div><div class="form-field"><label for="budgetLimit">Limite mensal (AOA)</label><input id="budgetLimit" type="number" min="1" placeholder="Ex.: 40000" value="${existing?.limit??''}" required></div>`;if(existing){} }else if(kind==='goal'){title.textContent='Novo objectivo';eyebrow.textContent='POUPAR COM UM PROPÓSITO';submit.textContent='Criar objectivo';html=`<div class="form-field"><label for="goalTitle">Nome do objectivo</label><input id="goalTitle" maxlength="70" placeholder="Ex.: Fundo de emergência" required></div><div class="form-grid"><div class="form-field"><label for="goalTarget">Valor pretendido (AOA)</label><input id="goalTarget" type="number" min="1" required></div><div class="form-field"><label for="goalSaved">Já poupaste (AOA)</label><input id="goalSaved" type="number" min="0" value="0"></div><div class="form-field full"><label for="goalDate">Data desejada</label><input id="goalDate" type="date" required></div></div>`;}else if(kind==='note'){title.textContent='Nova nota';eyebrow.textContent='GUARDA UMA IDEIA';submit.textContent='Guardar nota';html=`<div class="form-field"><label for="noteTitle">Título</label><input id="noteTitle" maxlength="80" required></div><div class="form-field"><label for="noteBody">A tua nota</label><textarea id="noteBody" maxlength="2000" required></textarea></div>`;}else if(kind==='event'){title.textContent='Novo evento';eyebrow.textContent='MARCA O QUE IMPORTA';submit.textContent='Guardar evento';html=`<div class="form-field"><label for="eventTitle">Nome do evento</label><input id="eventTitle" maxlength="80" required></div><div class="form-grid"><div class="form-field"><label for="eventDate">Data</label><input id="eventDate" type="date" value="${iso(today)}" required></div><div class="form-field"><label for="eventTime">Hora</label><input id="eventTime" type="time" value="09:00"></div></div>`;}fields.innerHTML=html;if(kind==='budget'&&editingBudgetId){const existingBudget=state.budgets.find(x=>x.id===editingBudgetId);if(existingBudget){document.getElementById('budgetCategory').value=existingBudget.category;}}if(kind==='transaction'){const typeSelect=document.getElementById('txType'),categorySelect=document.getElementById('txCategory');typeSelect.onchange=()=>{const previous=categorySelect.value;categorySelect.innerHTML=categoryOptionsFor(typeSelect.value);if([...categorySelect.options].some(o=>o.value===previous))categorySelect.value=previous;};}document.getElementById('modalBackdrop').classList.add('open');document.getElementById('modalBackdrop').setAttribute('aria-hidden','false');setTimeout(()=>fields.querySelector('input')?.focus(),50);}
function closeModal(){editingTransactionId=null;document.getElementById('modalBackdrop').classList.remove('open');document.getElementById('modalBackdrop').setAttribute('aria-hidden','true');modalKind=null;}
async function submitModal(e){e.preventDefault();try{if(modalKind==='transaction'){const amount=Number(document.getElementById('txAmount').value);if(!Number.isFinite(amount)||amount<=0)throw Error('Introduz um valor superior a zero.');const t={id:crypto.randomUUID(),type:document.getElementById('txType').value,amount,title:document.getElementById('txTitle').value.trim(),category:document.getElementById('txCategory').value,date:document.getElementById('txDate').value};if(!t.title||!t.date)throw Error('Preenche a descrição e a data.');if(editingTransactionId){const {data:linkedPlan}=await supabase.from('planner_items').select('id').eq('linked_transaction_id',editingTransactionId).eq('user_id',currentUser.id).maybeSingle();if(linkedPlan&&t.type!=='expense')throw Error('Este movimento está ligado a uma despesa paga no Plano mensal. Mantém o tipo como Saída.');const index=state.transactions.findIndex(x=>x.id===editingTransactionId);if(index>=0)state.transactions[index]={...state.transactions[index],...t,id:editingTransactionId};}else state.transactions.push(t);if(t.type==='expense'){const month=iso(new Date(today.getFullYear(),today.getMonth(),1));const b=state.budgets.find(x=>x.category===t.category&&x.monthStart===month);if(b)b.spent+=amount;}}
  if(modalKind==='budget'){const category=document.getElementById('budgetCategory').value,limit=Number(document.getElementById('budgetLimit').value);if(limit<=0)throw Error('Introduz um limite válido.');if(state.budgets.some(b=>b.category===category&&b.monthStart===iso(new Date(today.getFullYear(),today.getMonth(),1))&&b.id!==editingBudgetId))throw Error('Já existe um limite para esta categoria neste mês.');if(editingBudgetId){const b=state.budgets.find(x=>x.id===editingBudgetId);if(b){b.category=category;b.limit=limit;}}else state.budgets.push({id:crypto.randomUUID(),category,limit,spent:0,monthStart:iso(new Date(today.getFullYear(),today.getMonth(),1))});}
  if(modalKind==='goal'){const target=Number(document.getElementById('goalTarget').value),saved=Number(document.getElementById('goalSaved').value||0),title=document.getElementById('goalTitle').value.trim();if(target<=0||saved<0||saved>target)throw Error('Confirma os valores do objectivo.');state.goals.push({id:crypto.randomUUID(),title,target,saved,due:document.getElementById('goalDate').value,icon:'◎'});}
  if(modalKind==='note'){const title=document.getElementById('noteTitle').value.trim(),body=document.getElementById('noteBody').value.trim();if(!title||!body)throw Error('Preenche o título e o conteúdo.');state.notes.unshift({id:crypto.randomUUID(),title,body,date:iso(today)});}
  if(modalKind==='event'){const title=document.getElementById('eventTitle').value.trim(),date=document.getElementById('eventDate').value,time=document.getElementById('eventTime').value;if(!title||!date)throw Error('Preenche o nome e a data.');state.events.push({id:crypto.randomUUID(),title,date,time});}
  await saveState();if(editingTransactionId&&supabase){await supabase.from('planner_items').update({title:document.getElementById('txTitle').value.trim(),actual_amount:Number(document.getElementById('txAmount').value),category:document.getElementById('txCategory').value,updated_at:new Date().toISOString()}).eq('linked_transaction_id',editingTransactionId).eq('user_id',currentUser.id);}render();window.dispatchEvent(new Event('finora:transactions-changed'));closeModal();toast('Guardado e sincronizado.');}catch(err){document.getElementById('formError').textContent=err.message||'Não foi possível guardar.';}}
function applyTheme(theme){document.body.classList.toggle('dark',theme==='dark');state.settings.theme=theme;localStorage.setItem('finora-theme',theme);const el=document.getElementById('themeSetting');if(el)el.value=theme;}
function initEvents(){document.addEventListener('click',e=>{const nav=e.target.closest('[data-view]');if(nav){navigate(nav.dataset.view);return;}});document.getElementById('addTransactionTop').onclick=()=>openModal('transaction');document.getElementById('addTransactionPage').onclick=()=>openModal('transaction');document.getElementById('addBudgetButton').onclick=()=>openModal('budget');document.getElementById('allBudgets').addEventListener('click',async e=>{const edit=e.target.closest('[data-budget-edit]'),del=e.target.closest('[data-budget-delete]');if(edit){openModal('budget',edit.dataset.budgetEdit);return;}if(del){const id=del.dataset.budgetDelete;if(!confirm('Eliminar este limite? Os movimentos não serão apagados.'))return;try{const {error}=await supabase.from('budgets').delete().eq('id',id).eq('user_id',currentUser.id);if(error)throw error;state.budgets=state.budgets.filter(b=>b.id!==id);render();toast('Limite eliminado.');}catch(err){toast('Não foi possível eliminar o limite.');}}});document.getElementById('addGoalButton').onclick=()=>openModal('goal');document.getElementById('addNoteButton').onclick=()=>openModal('note');document.getElementById('addEventButton').onclick=()=>openModal('event');document.getElementById('closeModal').onclick=closeModal;document.getElementById('cancelModal').onclick=closeModal;document.getElementById('modalForm').onsubmit=submitModal;document.getElementById('modalBackdrop').addEventListener('click',e=>{if(e.target.id==='modalBackdrop')closeModal();});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});document.getElementById('transactionFilters').onclick=e=>{const b=e.target.closest('button[data-filter]');if(!b)return;activeFilter=b.dataset.filter;document.querySelectorAll('#transactionFilters button').forEach(x=>x.classList.toggle('selected',x===b));renderTransactions();};document.getElementById('transactionSearch').oninput=renderTransactions;document.getElementById('transactionTable').addEventListener('click',async e=>{const edit=e.target.closest('[data-edit-tx]'),del=e.target.closest('[data-delete-tx]');if(edit){openModal('transaction',edit.dataset.editTx);return;}if(del){const id=del.dataset.deleteTx;const {data:linked}=await supabase.from('planner_items').select('id').eq('linked_transaction_id',id).eq('user_id',currentUser.id).maybeSingle();if(linked){toast('Esta despesa está ligada ao Plano mensal. Reabre-a no plano antes de eliminar.');return;}if(!confirm('Eliminar este movimento?'))return;try{const {error:deleteError}=await supabase.from('transactions').delete().eq('id',id).eq('user_id',currentUser.id);if(deleteError)throw deleteError;state.transactions=state.transactions.filter(x=>x.id!==id);render();window.dispatchEvent(new Event('finora:transactions-changed'));toast('Movimento eliminado.');}catch(err){toast('Não foi possível eliminar o movimento.');}}});document.getElementById('chartPeriod').onchange=drawChart;document.getElementById('prevMonth').onclick=()=>{calendarDate.setMonth(calendarDate.getMonth()-1);renderCalendar();};document.getElementById('nextMonth').onclick=()=>{calendarDate.setMonth(calendarDate.getMonth()+1);renderCalendar();};document.getElementById('mobileMenu').onclick=()=>document.getElementById('sidebar').classList.toggle('open');document.getElementById('themeToggle').onclick=()=>{applyTheme(state.settings.theme==='dark'?'light':'dark');void saveState().catch(()=>toast('Não foi possível sincronizar as preferências.'));};document.getElementById('themeSetting').onchange=e=>applyTheme(e.target.value);document.getElementById('saveSettings').onclick=async()=>{state.settings.currency=document.getElementById('currencySetting').value;state.settings.frequency=document.getElementById('adviceFrequency').value;state.settings.language=document.getElementById('languageSetting').value;state.settings.theme=document.getElementById('themeSetting').value;try{await saveState();render();toast('Preferências sincronizadas.');}catch(error){toast('Não foi possível guardar as preferências.');}};document.getElementById('signOutButton').onclick=async()=>{const {error}=await supabase.auth.signOut();if(error)toast('Não foi possível terminar sessão.');};document.getElementById('readFeatured').onclick=()=>toast('Lição: tenta construir uma reserva equivalente a 3–6 meses de despesas essenciais, de forma gradual.');document.getElementById('notificationButton').onclick=()=>toast('Não tens notificações novas.');document.getElementById('profileButton').onclick=()=>navigate('settings');document.getElementById('topProfile').onclick=()=>navigate('settings');}

function setAuthMode(mode){
 const signup=mode==='signup',reset=mode==='reset',newPassword=mode==='new-password';
 document.getElementById('authNameWrap').hidden=!signup;
 document.getElementById('authPasswordWrap').hidden=reset;
 document.getElementById('authPassword').required=!reset;
 document.getElementById('authEmail').required=!newPassword;
 document.getElementById('authPassword').autocomplete=newPassword?'new-password':'current-password';
 document.getElementById('authPassword').placeholder=newPassword?'Nova palavra-passe (mínimo 8 caracteres)':'Pelo menos 8 caracteres';
 document.getElementById('authTitle').textContent=signup?'Criar a tua conta.':reset?'Recuperar acesso.':newPassword?'Definir nova palavra-passe.':'Bem-vindo à Finora.';
 document.getElementById('authIntro').textContent=signup?'Cria a tua conta pessoal para começares a organizar as tuas finanças.':reset?'Indica o teu email para receberes um link de recuperação.':newPassword?'Escolhe uma nova palavra-passe para a tua conta.':'Entra na tua conta para acompanhares as tuas finanças com segurança.';
 document.getElementById('authSubmit').textContent=signup?'Criar conta':reset?'Enviar link':newPassword?'Guardar palavra-passe':'Entrar';
 document.getElementById('authToggle').hidden=reset||newPassword;
 document.getElementById('authToggle').textContent=signup?'Já tenho conta':'Criar uma conta';
 document.getElementById('forgotPassword').hidden=signup||reset||newPassword;
 document.getElementById('authError').textContent='';
 document.getElementById('authForm').dataset.mode=mode;
}
function updateAccountUI(user,profile){
 const name=profile?.display_name||user.user_metadata?.display_name||user.email?.split('@')[0]||'Utilizador';
 const initials=name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
 ['sideUserName','settingsUserName'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent=name;});
 ['sideUserEmail','settingsUserEmail'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent=user.email||'';});
 ['sideAvatar','topProfile','settingsAvatar'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent=initials||'F';});
}
async function loadAdmin(){
 const nav=document.getElementById('adminNav');
 const {data:role,error:roleError}=await supabase.from('admin_roles').select('role').eq('user_id',currentUser.id).maybeSingle();
 const allowed=!roleError&&role?.role==='admin';
 nav.hidden=!allowed;
 if(!allowed)return;
 const {data,error}=await supabase.rpc('finora_admin_overview');
 if(error){document.getElementById('adminActivity').textContent='Não foi possível carregar os indicadores administrativos.';return;}
 const stats=[['Contas registadas',data.registered_accounts],['Activos em 30 dias',data.active_accounts_30d],['Movimentos recentes',data.transactions_created_30d],['Objectivos criados',data.goals_created]];
 document.getElementById('adminStats').innerHTML=stats.map(([label,value])=>`<article class="summary-card"><span class="card-label">${label}</span><div class="metric-value">${Number(value||0).toLocaleString('pt-PT')}</div></article>`).join('');
 document.getElementById('adminActivity').textContent=`Actividade registada nos últimos 30 dias: ${Number(data.feature_activity_30d||0).toLocaleString('pt-PT')}. Orçamentos criados: ${Number(data.budgets_created||0).toLocaleString('pt-PT')}.`;
}
async function activateSession(user){
 currentUser=user;window.dispatchEvent(new CustomEvent('finora:auth-changed',{detail:{user}}));
 try{
  const {data:profile,error}=await supabase.from('profiles').select('*').eq('id',user.id).maybeSingle();
  if(error)throw error;
  if(!profile)throw new Error('O perfil da conta ainda não foi criado. Confirma o trigger de criação de perfis no Supabase.');
  updateAccountUI(user,profile||{display_name:user.user_metadata?.display_name||''});
  await loadCloudState();
  await loadAdmin();
  document.body.classList.add('authenticated');
  document.getElementById('authScreen').hidden=true;
 }catch(error){
  console.error('Finora account load failed:',error);
  currentUser=null;
  document.getElementById('authError').textContent='Não foi possível carregar os dados da conta. Actualiza a página ou confirma as políticas RLS.';
 }
}
async function initSupabase(){
 try{
  if(!SUPABASE_URL||!SUPABASE_ANON_KEY)throw new Error('Configuração Supabase em falta.');
  const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2');
  supabase=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  setAuthMode('login');
  document.getElementById('authToggle').onclick=()=>setAuthMode(document.getElementById('authForm').dataset.mode==='signup'?'login':'signup');
  document.getElementById('forgotPassword').onclick=()=>setAuthMode('reset');
  document.getElementById('authForm').onsubmit=async e=>{
   e.preventDefault();
   const mode=e.currentTarget.dataset.mode||'login';
   const email=document.getElementById('authEmail').value.trim();
   const password=document.getElementById('authPassword').value;
   const name=document.getElementById('authName').value.trim();
   const errorEl=document.getElementById('authError');
   const submit=document.getElementById('authSubmit');
   errorEl.textContent='';submit.disabled=true;
   try{
    let result;
    if(mode==='signup'){
     if(!name)throw new Error('Introduz o teu nome.');
     result=await supabase.auth.signUp({email,password,options:{data:{display_name:name},emailRedirectTo:location.origin+location.pathname}});
     if(result.error)throw result.error;
     if(!result.data.session){errorEl.textContent='Conta criada. Confirma o teu email através do link enviado antes de iniciares sessão.';return;}
    }else if(mode==='reset'){
     result=await supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
     if(result.error)throw result.error;
     errorEl.textContent='Se existir uma conta para este email, receberás um link de recuperação.';
     return;
    }else if(mode==='new-password'){
     if(password.length<8)throw new Error('A palavra-passe deve ter pelo menos 8 caracteres.');
     result=await supabase.auth.updateUser({password});
     if(result.error)throw result.error;
     await supabase.auth.signOut();
     setAuthMode('login');
     errorEl.textContent='Palavra-passe actualizada. Já podes entrar com a nova palavra-passe.';
     return;
    }else{
     result=await supabase.auth.signInWithPassword({email,password});
     if(result.error)throw result.error;
    }
    if(result.data?.session)await activateSession(result.data.session.user);
   }catch(error){errorEl.textContent=error.message||'Não foi possível autenticar.';}
   finally{submit.disabled=false;}
  };
  const recoveryLink=location.hash.includes('type=recovery')||new URLSearchParams(location.search).get('type')==='recovery';
  const {data:{session},error}=await supabase.auth.getSession();
  if(error)throw error;
  if(session&&recoveryLink){document.body.classList.remove('authenticated');document.getElementById('authScreen').hidden=false;setAuthMode('new-password');}
  else if(session)await activateSession(session.user);
  else{document.body.classList.remove('authenticated');document.getElementById('authScreen').hidden=false;}
  supabase.auth.onAuthStateChange((event,sessionNow)=>{
   if(event==='SIGNED_OUT'||!sessionNow){
    currentUser=null;state=loadState();window.dispatchEvent(new CustomEvent('finora:auth-changed',{detail:{user:null}}));document.body.classList.remove('authenticated');
    document.getElementById('authScreen').hidden=false;setAuthMode('login');
   }else if(event==='SIGNED_IN'&&sessionNow.user.id!==currentUser?.id){
    setTimeout(()=>{if(sessionNow.user.id!==currentUser?.id)activateSession(sessionNow.user);},0);
   }else if(event==='PASSWORD_RECOVERY'){
    document.body.classList.remove('authenticated');
    document.getElementById('authScreen').hidden=false;
    setAuthMode('new-password');
   }
  });
 }catch(error){
  console.error('Supabase initialisation failed:',error);
  document.getElementById('authError').textContent='Não foi possível ligar ao Supabase. Confirma a configuração e tenta novamente.';
  document.getElementById('authScreen').hidden=false;
 }
}
function initPwa(){if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./service-worker.js').catch(err=>console.warn('PWA worker:',err));}
window.addEventListener('finora:data-changed',()=>{if(currentUser)loadCloudState().catch(err=>console.warn('Finora refresh:',err));});
initEvents();applyTheme(state.settings.theme);initSupabase();initPwa();
