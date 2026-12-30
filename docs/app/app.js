document.addEventListener('pointerdown',()=>{document.documentElement.dataset.input='pointer';},{capture:true,passive:true});
document.addEventListener('keydown',()=>{document.documentElement.dataset.input='keyboard';},{capture:true});
const $ = (q, root=document) => root.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rub = n => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n/100)+' ₽';
const money = n => {
  const raw=String(n ?? '').trim().replace(/[\s\u00a0\u202f]/g,'').replace(/₽$/,'');
  if(!/^\d+(?:[.,]\d{1,2})?$/.test(raw))throw Error('Введите сумму, например 2 000 или 2 000,50.');
  const v=Number(raw.replace(',','.'));
  if(!Number.isFinite(v)||!Number.isSafeInteger(Math.round(v*100)))throw Error('Укажите корректную сумму.');
  return Math.round(v*100);
};
// Keep zero as a value until editing; typing starts from an empty amount.
const editableMoneyField=el=>el instanceof HTMLInputElement&&(el.inputMode==='decimal'||el.matches('#expense-sheet #amount'))&&!el.readOnly&&!el.disabled;
function restoreUntouchedZero(el){if(el?.dataset?.emptyZero==='true'&&el.value===''){el.value='0';delete el.dataset.emptyZero;el.dispatchEvent(new Event('input',{bubbles:true}));}}
document.addEventListener('focusin',e=>{const el=e.target;if(!editableMoneyField(el))return;if(!el.placeholder)el.placeholder='0';if(/^0(?:[.,]0{1,2})?$/.test(el.value)){el.dataset.emptyZero='true';el.value='';}},true);
document.addEventListener('focusout',e=>restoreUntouchedZero(e.target),true);
document.addEventListener('submit',e=>{e.target.querySelectorAll('input[data-empty-zero]').forEach(restoreUntouchedZero);},true);
document.addEventListener('input',e=>{const el=e.target;if(!editableMoneyField(el))return;delete el.dataset.emptyZero;const clean=el.value.replace(/^0+(?=\d)/,'');if(clean!==el.value){const start=el.selectionStart,end=el.selectionEnd,removed=el.value.length-clean.length;el.value=clean;if(start!==null)el.setSelectionRange(Math.max(0,start-removed),Math.max(0,end-removed));}},true);
let features={},serverDay=null,closingPreview=null,renderedDay=null;
const supported=name=>!window.KOPIT_SUPABASE||features[name]===true;
const pendingMonth=()=>supported('manual_month_close')&&state.manual_month_close&&state.month<(serverDay||dateKey()).slice(0,7);
let pageFlow=null;
let state, revision, email, page='home', authMode='login';
const app=$('#app'), modal=$('#modal');
const dateNow=()=>new Date(new Date().toLocaleString('en-US',{timeZone:'Europe/Moscow'}));
const dateKey=()=>{const d=dateNow();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
async function api(path,data){if(window.KOPIT_SUPABASE){try{return await cloudApi(path,data);}catch(e){if(e.status===409)await load();if(e.status===401&&path==='action')auth();throw e;}}if(window.KOPIT_DEMO)return demoApi(path,data);const response=await fetch('/api/'+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});let body;try{body=await response.json();}catch{throw Error('Сервер недоступен. Проверьте подключение.');}if(!response.ok){if(response.status===409)await load();if(response.status===401&&path==='action')auth();throw Error(body.error||'Не удалось выполнить действие.');}return body;}
function accept(data){if(state&&data.revision<revision)return;state=data.state;revision=data.revision;email=data.email;features=data.features||{};serverDay=data.server_date||null;closingPreview=data.month_close_preview||null;}
async function load(renderPage=true){try{accept(await api('state'));if(renderPage)render();if(!window.KOPIT_DEMO)$('#logout').classList.remove('hidden');}catch(e){if(e.code==='recovery_required'){authMode='password';auth();}else if(e.status===401||(!window.KOPIT_SUPABASE&&!state))auth();else if(!state){app.innerHTML=`<section class="auth"><h1>Подключение</h1><p role="alert">${esc(e.message)}</p><button id="retry" class="primary">Повторить</button></section>`;$('#retry').onclick=()=>load();}else toast(e.message);}}
const members=()=>state?.household?.members||[];
const memberDeviceKey=()=>`kopit-member:${window.KOPIT_SUPABASE_CONFIG?.url||location.origin}:${location.pathname}:${email}`;
function activeMember(){let id;try{id=localStorage.getItem(memberDeviceKey());}catch{}if(id==='shared')return null;return members().find(m=>m.id===id)||(members().length===1?members()[0]:null);}
function ensureMember(){if(!supported('household')||!members().length||activeMember())return true;goPage('members');toast('Выберите, кто пользуется этим устройством.');return false;}
function memberNote(){return members().length?`<p class="member-note">Участник: <strong>${esc(activeMember()?.name||'не выбран')}</strong><br><span class="muted">Все расходы — из общего бюджета.</span></p>`:'';}
function sharedView(){try{return localStorage.getItem(memberDeviceKey())==='shared';}catch{return false;}}
function goalVisible(g){const owner=state.household?.owners?.[g.id];return !owner||owner===activeMember()?.id;}
const visibleGoals=()=>state.goals.filter(goalVisible);
function goalTransactionVisible(t){
 if(!['allocation','goal_expense'].includes(t.kind)||t.reserve_transfer)return true;
 if(t.goal_id){const owner=state.household?.owners?.[t.goal_id];return !owner||owner===activeMember()?.id;}
 return !state.goals.some(g=>g.name===t.goal_name&&!goalVisible(g));
}
function goalOwner(g){const id=state.household?.owners?.[g.id];return id?members().find(m=>m.id===id)?.name||'Личная цель':'Общая цель';}
function ownerField(g){return supported('household')&&members().length?`<label for="goal-owner">Для кого цель</label><select id="goal-owner"><option value="">Общая цель</option>${members().map(m=>`<option value="${m.id}" ${state.household?.owners?.[g?.id]===m.id?'selected':''}>${esc(m.name)} — личная</option>`).join('')}</select><p class="muted">Все цели пополняются из общих свободных денег. Личная цель показывается только выбранному владельцу.</p>`:'';}
function memberForm(member){const first=!members().length;open(member?'Имя участника':'Добавить участника',`<label for="member-name">Имя</label><input id="member-name" maxlength="60" required value="${esc(member?.name||'')}" autocomplete="off"><p class="muted">Это профиль внутри общего аккаунта. Отдельная почта и пароль не нужны.</p>`,async()=>{await action('household_member',{...(member?{id:member.id}:{}),name:$('#member-name').value.trim()});if(first){try{localStorage.setItem(memberDeviceKey(),members().at(-1).id);}catch{}}goPage('members');});}
function householdSettings(){
 $('#content').innerHTML=`<h1>Участники</h1><p class="muted">Один аккаунт, общий бюджет и общие деньги для всех целей. Список участников доступен на всех устройствах.</p>${members().length?`<section class="card"><label for="device-member">Кто пользуется этим устройством</label><select id="device-member"><option value="">Выберите участника</option><option value="shared" ${sharedView()?'selected':''}>Общий просмотр — только общие цели</option>${members().map(m=>`<option value="${m.id}" ${activeMember()?.id===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select><p class="muted" id="member-device-status" role="status">Выбор запоминается только в этом браузере. На другом устройстве можно выбрать другого участника.</p></section>`:'<p class="empty">Добавьте первого участника, чтобы отмечать его доходы и расходы.</p>'}<div class="member-list">${members().map(m=>`<div class="row"><strong>${esc(m.name)}</strong><button class="quiet" data-edit-member="${m.id}">Изменить имя</button></div>`).join('')}</div><button id="add-member" class="primary">+ Добавить участника</button><p class="muted">Старые операции остаются без участника. Личные цели показываются только при выборе их владельца. При общем просмотре видны общие цели. Любой вошедший по общей почте может переключить участника в настройках.</p>`;
 $('#add-member').onclick=()=>memberForm();document.querySelectorAll('[data-edit-member]').forEach(b=>b.onclick=()=>memberForm(members().find(m=>m.id===b.dataset.editMember)));
 if($('#device-member'))$('#device-member').onchange=()=>{try{const value=$('#device-member').value;if(value)localStorage.setItem(memberDeviceKey(),value);else localStorage.removeItem(memberDeviceKey());$('#member-device-status').textContent=value==='shared'?'Общий просмотр сохранён для этого устройства.':value?'Участник сохранён для этого устройства.':'Выберите участника перед записью расходов.';}catch{$('#member-device-status').textContent='Браузер не разрешил сохранить выбор.';}};
}
function actorMatches(t){const selected=$('#history-member')?.value||'';return !selected||(state.household?.actors?.[t.id]||'unassigned')===selected;}
async function action(type,data){if(supported('household')&&members().length&&['income','expense','daily_expenses','opening_details','allocate','goal_expense','closing_reserve'].includes(type)){if(!activeMember())throw Error('Выберите участника в настройках.');data={...data,actor_id:activeMember().id};}const result=await api('action',{...data,action:type,revision});accept(result);render();}
function toast(message){$('#toast').textContent=message;$('#toast').classList.remove('hidden');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.add('hidden'),4500);}
function auth(){
 $('#header-tools')?.remove();
 pageFlow=null;setupDraft=null;setupBack=[];state=null;revision=undefined;email=undefined;$('#logout').classList.add('hidden');
 const recovery=authMode==='recover',password=authMode==='password',register=authMode==='register';
 app.innerHTML=`<section class="auth"><div class="eyebrow">Копит / личный учёт</div><h1>${password?'Новый пароль':recovery?'Восстановить доступ':register?'Создать аккаунт':'Войти в Копит'}</h1><p class="muted">Месячный бюджет, резерв и накопления. Ваши записи доступны с разных устройств после входа.</p><form id="auth-form">${password?'':'<label for="email">Электронная почта</label><input id="email" type="email" autocomplete="email" required maxlength="254">'}${recovery?'':`<label for="password">Пароль</label><input id="password" type="password" autocomplete="${register||password?'new-password':'current-password'}" minlength="8" maxlength="200" required>`}<p id="form-error" role="alert"></p><button class="primary">${password?'Сохранить пароль':recovery?'Отправить ссылку':register?'Создать аккаунт':'Войти'}</button></form><button id="auth-toggle" class="quiet">${register||recovery||password?'Вернуться ко входу':'Первый раз здесь? Создать аккаунт'}</button>${window.KOPIT_SUPABASE&&!recovery&&!password?'<button id="recover" class="quiet">Забыли пароль?</button>':''}<div class="note">Начальный бюджет — 175 000 ₽. Его можно изменить в настройках.</div></section>`;
 $('#auth-toggle').onclick=()=>{authMode=register||recovery||password?'login':'register';auth();};if($('#recover'))$('#recover').onclick=()=>{authMode='recover';auth();};
 $('#auth-form').onsubmit=async e=>{e.preventDefault();const b=$('button.primary');b.disabled=true;try{const result=await api(authMode,{email:$('#email')?.value,password:$('#password')?.value});if(result.confirmation_required||recovery){$('#form-error').textContent=result.confirmation_required?'Откройте письмо и подтвердите почту. После этого войдите.':'Если аккаунт существует, на почту придёт ссылка для восстановления.';b.disabled=false;return;}authMode='login';await load();}catch(err){$('#form-error').textContent=err.message;b.disabled=false;}};
}
function progress(value,total){return `<div class="progress"><progress max="${Math.max(1,total)}" value="${Math.max(0,Math.min(value,total))}" aria-label="Накоплено ${esc(rub(value))} из ${esc(rub(total))}"></progress></div>`;}
const monthSpent=()=>((state.opening?.month===state.month?state.opening.spent:0)||0)+state.transactions.filter(t=>t.kind==='expense'&&t.date.startsWith(state.month)).reduce((a,t)=>a+t.amount,0);
const iconPaths={
 trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
 check:'<path d="m5 12 4 4 10-10"/>',
 home:'<path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-8h6v8"/>',
 categories:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7m-3.5-3.5v7"/>',
 goals:'<path d="M5 22V3m0 1h13l-3 5 3 5H5"/><circle cx="11" cy="8.5" r="1"/>',
 history:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 3M3 4v5h5"/>',
 settings:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
 tutorial:'<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Zm0 0v15"/><path d="M6 8h3m-3 4h3m6-4h3m-3 4h3"/>',
 coffee:'<path d="M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Zm13 1h2a3 3 0 0 1 0 6h-2M3 22h16M7 3v3m4-4v4m4-3v3"/>',
 car:'<path d="m4 9 2-5h12l2 5M3 9h18v9H3V9Zm2 9v3m14-3v3"/><circle cx="7" cy="13" r="1"/><circle cx="17" cy="13" r="1"/><path d="M10 14h4"/>',
 heart:'<path d="M12 21 3 12C-2 5 7 0 12 7 17 0 26 5 21 12Z"/>',
 star:'<path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z"/>',
 sun:'<circle cx="12" cy="12" r="5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
 plane:'<path d="m3 11 8-2 4-7 3 1-2 6 6 3-1 2-6-1-2 6 2 2-1 1-4-2-2-4-5-3Z"/>',
 laptop:'<rect x="4" y="3" width="16" height="13" rx="1"/><path d="M4 16 1 21h22l-3-5M9 10l2 2 4-5"/>',
 reserve:'<path d="M4 7h16v14H4V7Zm2 0V4h12v3M4 11h16"/><circle cx="12" cy="16" r="2"/>',
 leaf:'<path d="M5 19C-2 7 12 3 21 3c0 12-5 21-16 16Zm0 0 10-9M5 19l-2 3"/>'
};
Object.assign(iconPaths,{
 groceries:'<path d="M4 9h16l-2 12H6L4 9Zm3 0 3-6m7 6-3-6M9 13v4m6-4v4"/>',
 restaurant:'<path d="M5 2v7m3-7v7M3 2v5c0 3 7 3 7 0V2M6.5 10v12M19 2c-4 3-4 9 0 10V2Zm0 10v10"/>',
 water:'<path d="M12 2C9 7 4 12 4 16a8 8 0 0 0 16 0c0-4-5-9-8-14ZM8 15c0 3 1 4 4 4"/>',
 book:'<path d="M5 3h14v18H5a3 3 0 0 1 0-6h14M5 3a3 3 0 0 0-3 3v12M8 7h7m-7 4h4"/>',
 education:'<path d="m2 8 10-5 10 5-10 5L2 8Zm4 3v6c4 3 8 3 12 0v-6M22 8v9"/>',
 phone:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 5h4m-3 14h2"/>',
 wifi:'<path d="M2 8c6-5 14-5 20 0M5 12c4-4 10-4 14 0M8 16c2-2 6-2 8 0"/><circle cx="12" cy="20" r="1"/>',
 game:'<path d="M7 7h10c4 0 6 10 4 12s-5-3-7-3h-4c-2 0-5 5-7 3S3 7 7 7Z"/><path d="M6 10v5m-2.5-2.5h5M16 11h.1M19 14h.1"/>',
 music:'<path d="M9 18V5l11-3v14M9 8l11-3"/><ellipse cx="6" cy="19" rx="3" ry="2"/><ellipse cx="17" cy="17" rx="3" ry="2"/>',
 camera:'<path d="M3 7h4l2-3h6l2 3h4v14H3V7Z"/><circle cx="12" cy="14" r="4"/>',
 paint:'<path d="m14 3 7 7-11 9-5-5L14 3Zm-9 11-3 8 8-3M11 6l7 7"/>',
 sport:'<path d="M2 8v8m3-10v12m3-8h8m0-4v12m3-10v8m3-6v4"/>',
 bike:'<circle cx="5" cy="17" r="4"/><circle cx="19" cy="17" r="4"/><path d="m5 17 5-9 5 9H5Zm5-9h7l2 9M8 5h4m3-1h3v4"/>',
 walk:'<circle cx="14" cy="3.5" r="2"/><path d="m9 10 4-4 4 4 4 1m-8-5-3 8 5 3 1 5m-6-8-4 7m4-11H5"/>',
 medical:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4m-4 4v6m-3-3h6"/>',
 pet:'<ellipse cx="12" cy="17" rx="5" ry="4"/><ellipse cx="4" cy="10" rx="2" ry="3"/><ellipse cx="9" cy="6" rx="2" ry="3"/><ellipse cx="15" cy="6" rx="2" ry="3"/><ellipse cx="20" cy="10" rx="2" ry="3"/>',
 gift:'<path d="M3 8h18v5H3V8Zm2 5v9h14v-9M12 8v14"/><path d="M12 8C2 8 5-2 12 8c7-10 10 0 0 0Z"/>',
 clothes:'<path d="m8 3 4 2 4-2 6 5-4 4-2-2v12H8V10l-2 2-4-4 6-5Z"/>',
 shoe:'<path d="M3 6h5l3 8 10 3v4H3V6ZM3 17h18m-9-7 3 1m-2 2 3 1"/>',
 tools:'<path d="M15 2a6 6 0 0 0-7 8L2 17l5 5 7-8a6 6 0 0 0 8-7l-5 4-4-4 2-5Z"/>',
 train:'<rect x="5" y="2" width="14" height="17" rx="3"/><path d="M5 11h14M12 3v8M8 19l-3 3m11-3 3 3M8 15h.1m8 0h.1"/>',
 bus:'<rect x="4" y="3" width="16" height="17" rx="2"/><path d="M4 12h16M7 20v2m10-2v2M7 16h.1m10 0h.1M8 6h8"/>',
 boat:'<path d="M12 2v14M12 3l8 10h-8m-2-8L4 13h6M2 16h20l-4 5H6l-4-5Z"/>',
 bank:'<path d="m2 7 10-5 10 5H2Zm3 3v8m5-8v8m4-8v8m5-8v8M2 22h20M3 19h18"/>',
 wallet:'<path d="M20 7V3L3 6v15h18V7H3M16 11h6v6h-6v-6Z"/><path d="M18 14h.1"/>',
 coin:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="7"/><path d="M10 17V7h4a3 3 0 0 1 0 6h-6m0 2h6"/>',
 chart:'<path d="M3 3v18h19M6 16l5-6 4 3 6-8m-5 0h5v5"/>',
 calendar:'<rect x="3" y="5" width="18" height="17" rx="1"/><path d="M7 2v6m10-6v6M3 11h18m-14 4h3m4 0h3m-10 4h3"/>',
 moon:'<path d="M20 15A9 9 0 0 1 9 3a10 10 0 1 0 11 12Z"/>',
 umbrella:'<path d="M2 11a10 10 0 0 1 20 0H2Zm10-9v17c0 4 5 4 5 0"/>'
});
Object.assign(iconPaths,{"shopping-basket": "<path d=\"m15 11-1 9\"/><path d=\"m19 11-4-7\"/><path d=\"M2 11h20\"/><path d=\"m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4\"/><path d=\"M4.5 15.5h15\"/><path d=\"m5 11 4-7\"/><path d=\"m9 11 1 9\"/>", "utensils": "<path d=\"M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2\"/><path d=\"M7 2v20\"/><path d=\"M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7\"/>", "coffee": "<path d=\"M10 2v2\"/><path d=\"M14 2v2\"/><path d=\"M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1\"/><path d=\"M6 2v2\"/>", "pizza": "<path d=\"m12 14-1 1\"/><path d=\"m13.75 18.25-1.25 1.42\"/><path d=\"M17.775 5.654a15.68 15.68 0 0 0-12.121 12.12\"/><path d=\"M18.8 9.3a1 1 0 0 0 2.1 7.7\"/><path d=\"M21.964 20.732a1 1 0 0 1-1.232 1.232l-18-5a1 1 0 0 1-.695-1.232A19.68 19.68 0 0 1 15.732 2.037a1 1 0 0 1 1.232.695z\"/>", "apple": "<path d=\"M12 6.528V3a1 1 0 0 1 1-1h0\"/><path d=\"M18.237 21A15 15 0 0 0 22 11a6 6 0 0 0-10-4.472A6 6 0 0 0 2 11a15.1 15.1 0 0 0 3.763 10 3 3 0 0 0 3.648.648 5.5 5.5 0 0 1 5.178 0A3 3 0 0 0 18.237 21\"/>", "wine": "<path d=\"M8 22h8\"/><path d=\"M7 10h10\"/><path d=\"M12 15v7\"/><path d=\"M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5Z\"/>", "house": "<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"/><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/>", "key-round": "<path d=\"M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z\"/><circle cx=\"16.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>", "sofa": "<path d=\"M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3\"/><path d=\"M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z\"/><path d=\"M4 18v2\"/><path d=\"M20 18v2\"/><path d=\"M12 4v9\"/>", "lamp": "<path d=\"M12 12v6\"/><path d=\"M4.077 10.615A1 1 0 0 0 5 12h14a1 1 0 0 0 .923-1.385l-3.077-7.384A2 2 0 0 0 15 2H9a2 2 0 0 0-1.846 1.23Z\"/><path d=\"M8 20a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z\"/>", "plug": "<path d=\"M12 22v-5\"/><path d=\"M15 8V2\"/><path d=\"M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z\"/><path d=\"M9 8V2\"/>", "droplets": "<path d=\"M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z\"/><path d=\"M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97\"/>", "washing-machine": "<path d=\"M3 6h3\"/><path d=\"M17 6h.01\"/><rect width=\"18\" height=\"20\" x=\"3\" y=\"2\" rx=\"2\"/><circle cx=\"12\" cy=\"13\" r=\"5\"/><path d=\"M12 18a2.5 2.5 0 0 0 0-5 2.5 2.5 0 0 1 0-5\"/>", "spray-can": "<path d=\"M3 3h.01\"/><path d=\"M7 5h.01\"/><path d=\"M11 7h.01\"/><path d=\"M3 7h.01\"/><path d=\"M7 9h.01\"/><path d=\"M3 11h.01\"/><rect width=\"4\" height=\"4\" x=\"15\" y=\"5\"/><path d=\"m19 9 2 2v10c0 .6-.4 1-1 1h-6c-.6 0-1-.4-1-1V11l2-2\"/><path d=\"m13 14 8-2\"/><path d=\"m13 19 8-2\"/>", "cooking-pot": "<path d=\"M2 12h20\"/><path d=\"M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8\"/><path d=\"m4 8 16-4\"/><path d=\"m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8\"/>", "car": "<path d=\"M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2\"/><circle cx=\"7\" cy=\"17\" r=\"2\"/><path d=\"M9 17h6\"/><circle cx=\"17\" cy=\"17\" r=\"2\"/>", "bus": "<path d=\"M8 6v6\"/><path d=\"M15 6v6\"/><path d=\"M2 12h19.6\"/><path d=\"M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3\"/><circle cx=\"7\" cy=\"18\" r=\"2\"/><path d=\"M9 18h5\"/><circle cx=\"16\" cy=\"18\" r=\"2\"/>", "train-front": "<path d=\"M8 3.1V7a4 4 0 0 0 8 0V3.1\"/><path d=\"m9 15-1-1\"/><path d=\"m15 15 1-1\"/><path d=\"M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z\"/><path d=\"m8 19-2 3\"/><path d=\"m16 19 2 3\"/>", "bike": "<circle cx=\"18.5\" cy=\"17.5\" r=\"3.5\"/><circle cx=\"5.5\" cy=\"17.5\" r=\"3.5\"/><circle cx=\"15\" cy=\"5\" r=\"1\"/><path d=\"M12 17.5V14l-3-3 4-3 2 3h2\"/>", "plane": "<path d=\"M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z\"/>", "fuel": "<path d=\"M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5\"/><path d=\"M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16\"/><path d=\"M2 21h13\"/><path d=\"M3 9h11\"/>", "parking-circle": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9 17V7h4a3 3 0 0 1 0 6H9\"/>", "ship": "<path d=\"M12 10.189V14\"/><path d=\"M12 2v3\"/><path d=\"M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6\"/><path d=\"M19.38 20A11.6 11.6 0 0 0 21 14l-8.188-3.639a2 2 0 0 0-1.624 0L3 14a11.6 11.6 0 0 0 2.81 7.76\"/><path d=\"M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1\"/>", "map-pin": "<path d=\"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0\"/><circle cx=\"12\" cy=\"10\" r=\"3\"/>", "luggage": "<path d=\"M6 20a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2\"/><path d=\"M8 18V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v14\"/><path d=\"M10 20h4\"/><circle cx=\"16\" cy=\"20\" r=\"2\"/><circle cx=\"8\" cy=\"20\" r=\"2\"/>", "ticket": "<path d=\"M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z\"/><path d=\"M13 5v2\"/><path d=\"M13 17v2\"/><path d=\"M13 11v2\"/>", "hotel": "<path d=\"M10 22v-6.57\"/><path d=\"M12 11h.01\"/><path d=\"M12 7h.01\"/><path d=\"M14 15.43V22\"/><path d=\"M15 16a5 5 0 0 0-6 0\"/><path d=\"M16 11h.01\"/><path d=\"M16 7h.01\"/><path d=\"M8 11h.01\"/><path d=\"M8 7h.01\"/><rect x=\"4\" y=\"2\" width=\"16\" height=\"20\" rx=\"2\"/>", "tent": "<path d=\"M3.5 21 14 3\"/><path d=\"M20.5 21 10 3\"/><path d=\"M15.5 21 12 15l-3.5 6\"/><path d=\"M2 21h20\"/>", "compass": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z\"/>", "footprints": "<path d=\"M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z\"/><path d=\"M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z\"/><path d=\"M16 17h4\"/><path d=\"M4 13h4\"/>", "heart-pulse": "<path d=\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\"/><path d=\"M3.22 13H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27\"/>", "pill": "<path d=\"m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z\"/><path d=\"m8.5 8.5 7 7\"/>", "stethoscope": "<path d=\"M11 2v2\"/><path d=\"M5 2v2\"/><path d=\"M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1\"/><path d=\"M8 15a6 6 0 0 0 12 0v-3\"/><circle cx=\"20\" cy=\"10\" r=\"2\"/>", "dumbbell": "<path d=\"M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z\"/><path d=\"m2.5 21.5 1.4-1.4\"/><path d=\"m20.1 3.9 1.4-1.4\"/><path d=\"M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z\"/><path d=\"m9.6 14.4 4.8-4.8\"/>", "shirt": "<path d=\"M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z\"/>", "scissors": "<circle cx=\"6\" cy=\"6\" r=\"3\"/><path d=\"M8.12 8.12 12 12\"/><path d=\"M20 4 8.12 15.88\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><path d=\"M14.8 14.8 20 20\"/>", "sparkles": "<path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\"/><path d=\"M20 2v4\"/><path d=\"M22 4h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/>", "book-open": "<path d=\"M12 7v14\"/><path d=\"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z\"/>", "graduation-cap": "<path d=\"M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z\"/><path d=\"M22 10v6\"/><path d=\"M6 12.5V16a6 3 0 0 0 12 0v-3.5\"/>", "languages": "<path d=\"m5 8 6 6\"/><path d=\"m4 14 6-6 2-3\"/><path d=\"M2 5h12\"/><path d=\"M7 2h1\"/><path d=\"m22 22-5-10-5 10\"/><path d=\"M14 18h6\"/>", "music": "<path d=\"M9 18V5l12-2v13\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><circle cx=\"18\" cy=\"16\" r=\"3\"/>", "clapperboard": "<path d=\"m12.296 3.464 3.02 3.956\"/><path d=\"M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3z\"/><path d=\"M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/><path d=\"m6.18 5.276 3.1 3.899\"/>", "gamepad-2": "<line x1=\"6\" x2=\"10\" y1=\"11\" y2=\"11\"/><line x1=\"8\" x2=\"8\" y1=\"9\" y2=\"13\"/><line x1=\"15\" x2=\"15.01\" y1=\"12\" y2=\"12\"/><line x1=\"18\" x2=\"18.01\" y1=\"10\" y2=\"10\"/><path d=\"M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z\"/>", "palette": "<path d=\"M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\"/><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>", "camera": "<path d=\"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/>", "smartphone": "<rect width=\"14\" height=\"20\" x=\"5\" y=\"2\" rx=\"2\" ry=\"2\"/><path d=\"M12 18h.01\"/>", "laptop": "<path d=\"M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z\"/><path d=\"M20.054 15.987H3.946\"/>", "wifi": "<path d=\"M12 20h.01\"/><path d=\"M2 8.82a15 15 0 0 1 20 0\"/><path d=\"M5 12.859a10 10 0 0 1 14 0\"/><path d=\"M8.5 16.429a5 5 0 0 1 7 0\"/>", "headphones": "<path d=\"M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3\"/>", "briefcase-business": "<path d=\"M12 12h.01\"/><path d=\"M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2\"/><path d=\"M22 13a18.15 18.15 0 0 1-20 0\"/><rect width=\"20\" height=\"14\" x=\"2\" y=\"6\" rx=\"2\"/>", "wrench": "<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z\"/>", "hammer": "<path d=\"m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9\"/><path d=\"m18 15 4-4\"/><path d=\"m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5\"/>", "gift": "<path d=\"M12 7v14\"/><path d=\"M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8\"/><path d=\"M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5\"/><rect x=\"3\" y=\"7\" width=\"18\" height=\"4\" rx=\"1\"/>", "baby": "<path d=\"M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5\"/><path d=\"M15 12h.01\"/><path d=\"M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1\"/><path d=\"M9 12h.01\"/>", "paw-print": "<circle cx=\"11\" cy=\"4\" r=\"2\"/><circle cx=\"18\" cy=\"8\" r=\"2\"/><circle cx=\"20\" cy=\"16\" r=\"2\"/><path d=\"M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z\"/>", "flower-2": "<path d=\"M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1\"/><circle cx=\"12\" cy=\"8\" r=\"2\"/><path d=\"M12 10v12\"/><path d=\"M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5Z\"/><path d=\"M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5Z\"/>", "hand-heart": "<path d=\"M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16\"/><path d=\"m14.45 13.39 5.05-4.694C20.196 8 21 6.85 21 5.75a2.75 2.75 0 0 0-4.797-1.837.276.276 0 0 1-.406 0A2.75 2.75 0 0 0 11 5.75c0 1.2.802 2.248 1.5 2.946L16 11.95\"/><path d=\"m2 15 6 6\"/><path d=\"m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a1 1 0 0 0-2.75-2.91\"/>", "receipt": "<path d=\"M12 17V7\"/><path d=\"M16 8h-6a2 2 0 0 0 0 4h4a2 2 0 0 1 0 4H8\"/><path d=\"M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z\"/>", "landmark": "<path d=\"M10 18v-7\"/><path d=\"M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z\"/><path d=\"M14 18v-7\"/><path d=\"M18 18v-7\"/><path d=\"M3 22h18\"/><path d=\"M6 18v-7\"/>", "ellipsis": "<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/>"});
Object.assign(iconPaths,{"edit":"<path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\"/><path d=\"m15 5 4 4\"/>","diary":"<path d=\"M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4\"/><path d=\"M2 6h4\"/><path d=\"M2 10h4\"/><path d=\"M2 14h4\"/><path d=\"M2 18h4\"/><path d=\"M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z\"/>"});
const iconGroups=[["Быт", [["shopping-basket", "Продукты"], ["utensils", "Еда"], ["coffee", "Кофе"], ["pizza", "Пицца"], ["apple", "Фрукты"], ["wine", "Напитки"], ["house", "Дом"], ["key-round", "Аренда"], ["sofa", "Мебель"], ["lamp", "Освещение"], ["plug", "Коммунальные"], ["droplets", "Вода"], ["washing-machine", "Техника"], ["spray-can", "Уборка"], ["cooking-pot", "Кухня"]]], ["В пути", [["car", "Машина"], ["bus", "Автобус"], ["train-front", "Поезд"], ["bike", "Велосипед"], ["plane", "Самолёт"], ["fuel", "Топливо"], ["parking-circle", "Парковка"], ["ship", "Корабль"], ["map-pin", "Место"], ["luggage", "Багаж"], ["ticket", "Билеты"], ["hotel", "Отель"], ["tent", "Кемпинг"], ["compass", "Походы"], ["footprints", "Прогулки"]]], ["Для себя", [["heart-pulse", "Здоровье"], ["pill", "Аптека"], ["stethoscope", "Врач"], ["dumbbell", "Спорт"], ["shirt", "Одежда"], ["scissors", "Стрижка"], ["sparkles", "Уход"], ["book-open", "Книги"], ["graduation-cap", "Образование"], ["languages", "Языки"], ["music", "Музыка"], ["clapperboard", "Кино"], ["gamepad-2", "Игры"], ["palette", "Творчество"], ["camera", "Фотография"]]], ["Другое", [["smartphone", "Телефон"], ["laptop", "Компьютер"], ["wifi", "Интернет"], ["headphones", "Наушники"], ["briefcase-business", "Работа"], ["wrench", "Ремонт"], ["hammer", "Инструменты"], ["gift", "Подарки"], ["baby", "Дети"], ["paw-print", "Питомцы"], ["flower-2", "Цветы"], ["hand-heart", "Помощь"], ["receipt", "Счета"], ["landmark", "Налоги"], ["ellipsis", "Прочее"]]]];
const categoryIconLabels=Object.fromEntries(iconGroups.flatMap(g=>g[1]));

function pictogram(name,extra=''){return `<svg class="pictogram ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]||iconPaths.star}</svg>`;}
function itemIcon(item){if(item?.icon)return item.icon;const name=(item?.name||'').toLowerCase();if(/запас|резерв/.test(name))return 'reserve';if(/жиль|дом|аренд/.test(name))return 'home';if(/еда|кафе|продукт/.test(name))return 'coffee';if(/машин|авто/.test(name))return 'car';if(/отпуск|путеш/.test(name))return 'plane';if(/ноут|техник/.test(name))return 'laptop';if(/здоров|себя/.test(name))return 'heart';return 'star';}
function iconPicker(item){const chosen=itemIcon(item),group=Math.max(0,iconGroups.findIndex(g=>g[1].some(([id])=>id===chosen)));return `<fieldset class="icon-picker"><legend>Пиктограмма</legend><input id="icon-choice" type="hidden" value="${esc(chosen)}"><div class="icon-groups" role="group" aria-label="Группы пиктограмм">${iconGroups.map(([name],i)=>`<button type="button" data-icon-group="${i}" aria-pressed="${i===group}">${name}</button>`).join('')}</div>${iconGroups.map(([,items],i)=>`<div class="icon-grid" data-icon-panel="${i}" ${i===group?'':'hidden'}>${items.map(([id,name])=>`<button type="button" data-icon-choice="${id}" aria-label="${name}" aria-pressed="${chosen===id}" class="${chosen===id?'selected':''}">${pictogram(id)}</button>`).join('')}</div>`).join('')}<p class="muted">60 пиктограмм · единый контурный стиль</p></fieldset>`;}
function littleHuman(){return `<svg class="little-human" viewBox="0 0 240 180" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="124" cy="38" r="18" fill="#f1e76b"/><path d="M110 29c5-13 25-12 31 2M117 39h1m13 0h1m-12 6c4 4 8 4 12 0M110 56l-12 12-5 33 32 12 29-12-8-33-13-12M101 69 70 91 47 75m99-6 27 24 21-21M110 107l-31 27c-13 8-15 18 5 20l42-16 37 17c17 0 18-12 4-20l-28-29M46 74l-4-9m4 9 8-7m141 4 3-10m-3 10-8-6M118 70v17h12V70M32 156h172"/><circle cx="42" cy="47" r="19"/><path d="M36 47h12m-6-6v12M186 34h26v25h-26zM190 29h18M189 44h20M196 49h6m-14 61 4-7 4 7 8 1-6 5 2 8-8-4-7 4 1-8-6-5 8-1"/></svg>`;}
function tutorial(){
  const steps=[
    {n:'00',title:'Начните с фактических денег',text:'При первом входе задайте бюджет на месяц, укажите уже потраченное и сколько денег действительно есть. Разделите их на остаток текущего месяца и резерв. Накопления целей укажите отдельно, не учитывая их повторно в общей сумме. Категории и их лимиты необязательны. Проверьте итог и нажмите «Сохранить и начать»: стартовые остатки сохранятся вместе, без фиктивных доходов и расходов.',image:'tutorial-setup.png',alt:'Первоначальная настройка: месячный бюджет',caption:'Первый вход → пошаговая настройка',button:'Открыть настройки',page:'settings'},
    {n:'01',title:'Смотрите, сколько осталось на месяц',text:'На главной крупно показан остаток, ниже — ориентиры на неделю и день. Это подсказки на оставшиеся дни, а не дополнительные деньги. Резерв и свободные деньги показаны отдельно. Ниже — расходы по категориям, месячные лимиты и сколько осталось. Цели и распределение находятся во вкладке «Цели». Бюджет можно изменить в настройках: меняется план, сами остатки не перекладываются. При перерасходе сумма показывается с минусом; деньги из целей автоматически не забираются.',image:'tutorial-budget.png',alt:'Главная с остатком, резервом и месячными лимитами категорий',caption:'Обзор → деньги на первом месте',button:'Открыть обзор',page:'home'},
    {n:'02',title:'Записывайте каждое поступление',text:'Нажмите «+ Доход» на главной и введите сумму. Доход пополняет резерв следующего месяца до одного месячного бюджета. Перерасход не погашается поступлениями: он уменьшает сумму, доступную в следующем месяце. Оставшаяся часть появляется в строке «Доступно для целей». Например: бюджет 100 000 ₽, остаток 60 000 ₽, уже потрачено 40 000 ₽, резерв 70 000 ₽. Из нового дохода 80 000 ₽ в резерв пойдёт 30 000 ₽, а свободными станут 50 000 ₽.',image:'tutorial-income.png',alt:'Нижнее окно добавления дохода с одним полем суммы',caption:'Обзор → + Доход',button:'Вернуться в обзор',page:'home'},
    {n:'03',title:'Записывайте расходы в своих категориях',text:'Нажмите «− Расход», укажите сумму, категорию и дату. Сегодня выбрано по умолчанию; доступны даты активного месяца не позднее сегодня. Новую категорию можно создать прямо из формы — сумма и дата сохранятся. Теги необязательны. Категории, пиктограммы и лимиты меняются в настройках; архивную категорию можно вернуть, её прежние записи остаются в истории.',image:'tutorial-expense.png',alt:'Новая форма расхода: сумма, категория и изменяемая дата',caption:'Обзор → − Расход; Настройки → Категории расходов',button:'Открыть категории',page:'categories'},
    {n:'04',title:'Заполняйте дневник несколькими строками',text:'Нажмите иконку блокнота рядом с датой. На отдельной странице «Как прошёл день?» выберите день и нажмите «+ Добавить расход». В каждой строке выберите категорию и введите сумму. Ненужную строку можно убрать. Уже записанные суммы показаны отдельно: повторно вводить их не нужно. Проверьте итог новых расходов. Если за день нет записанных расходов, доступна отметка «Сегодня без расходов». Сохраните весь список одной кнопкой.',image:'tutorial-daily.png',alt:'Дневник расходов с несколькими строками и итоговой суммой',caption:'Иконка дневника рядом с датой → расходы за день',button:'Открыть дневник',flow:true},
    {n:'05',title:'Распределяйте свободные деньги осознанно',text:'Когда обеспечены текущий месяц и резерв следующего, во вкладке «Цели» нажмите «Распределить»: откроется отдельная страница. Ползунки меняют суммы с шагом 500 ₽ и не позволяют превысить доступное. В полях рядом можно ввести точную сумму, включая копейки. Выберите цели или «Резерв будущих зарплат». Нераспределённый остаток меньше 500 ₽ отправится в резерв при сохранении — это показано заранее. Остаток ровно 500 ₽ останется свободным. Резерв может хранить деньги на несколько месяцев.',image:'tutorial-allocation.png',alt:'Актуальное распределение с ползунками, точными суммами и строкой резерва',caption:'Цели → Распределить',button:'Открыть цели',page:'goals'},
    {n:'06',title:'Копите на конкретные цели',text:'Добавьте название цели, нужную сумму, уже накопленное и срок по желанию. Кольцо показывает прогресс; нажмите строку цели, чтобы открыть её карточку, пополнения и историю. Пополнение использует свободные деньги. Достигнутую цель можно завершить, сохранив накопления. Просроченную дату можно перенести или убрать. Изменение «Уже накоплено» у существующей цели требует подтверждения: это корректировка фактических денег, она меняет общий капитал и записывается в журнал.',image:'tutorial-goals.png',alt:'Карточка цели с кольцом прогресса, остатком и историей',caption:'Цели → карточка цели → редактирование',button:'Открыть цели',page:'goals'},
    {n:'07',title:'Исправляйте записи через историю',text:'В «Истории» выберите месяц и нажмите «Изменить» рядом с доходом или расходом. Запись активного месяца можно исправить или удалить; отмена последнего удаления остаётся доступна до завершения месяца, в том числе после перезагрузки. Если доход уже использован, приложение не станет скрыто списывать деньги из целей или делать резерв отрицательным. Для старого дохода без записанного распределения нужна отдельная сверка. Закрытые месяцы доступны для просмотра.',image:'tutorial-history.png',alt:'Актуальная история по дням с суммами и действиями исправления',caption:'История → Изменить → сохранить или удалить',button:'Открыть историю',page:'history'},
    {n:'08',title:'Завершайте месяц вручную',text:'С первого числа нового месяца на главной появляется блок «Завершить месяц». Он остаётся, даже если выйти из сценария. Сначала распределите свободные деньги по целям или отправьте их в резерв. Переносится весь остаток, недостающее берётся из резерва, неиспользованный резерв сохраняется. Если денег не хватает, месяц всё равно начнётся с доступной суммой и предупреждением о дефиците. Пропущенные месяцы закрываются по очереди; повторное нажатие не выполняет тот же переход второй раз.',image:'tutorial-month.png',alt:'Ручное завершение месяца с переносом остатков и отдельными кнопками распределения',caption:'Обзор → Завершить месяц → проверить и перенести',button:'Вернуться в обзор',page:'home'},
    {n:'09',title:'Проверяйте результат сохранения',text:'После подтверждения действия записи сохраняются в аккаунте и доступны на другом устройстве. Если связь прервалась и результат неизвестен, перезагрузите страницу: приложение повторит тот же запрос, а сервер не выполнит его дважды. Проверьте историю, прежде чем создавать новую запись вручную. В демоверсии изменения исчезают после перезагрузки; тестовая версия предназначена для вымышленных данных.',image:'tutorial-reserve.png',alt:'Главная после загрузки с отдельными суммами месяца, резерва и целей',caption:'После сохранения → сверить остатки и историю',button:'Открыть обзор',page:'home'}
  ];
  $('#content').innerHTML=`<section class="tutorial-intro"><span class="eyebrow">Инструкция / бюджет в своём темпе</span><h1>Как пользоваться «Копит»</h1><h2>Суть подхода: зарплата самому себе</h2><p>Доход может приходить нерегулярно, а расходы на жизнь повторяются каждый месяц. Вы выбираете месячный бюджет и отделяете деньги на жизнь от резерва будущих месяцев и накоплений на цели.</p><p>Так вы ориентируетесь на понятную сумму расходов, а не на размер последнего поступления. Бюджет — это план: приложение распределяет только деньги, которые у вас действительно есть.</p><div class="tutorial-principle"><strong>Три отдельных назначения денег</strong><p><b>Остаток месяца</b> — на повседневные расходы до его конца.</p><p><b>Резерв</b> — на будущие месяцы; он может быть больше одной зарплаты.</p><p><b>Цели</b> — отдельные накопления на конкретные покупки и планы.</p></div><p>Новый доход сначала обеспечивает месяц и минимальный резерв. Только оставшуюся свободную сумму вы направляете на цели или дополнительный запас.</p><a class="tutorial-anchor" href="#guide-00">Перейти к пошаговой инструкции ↓</a><details class="tutorial-contents"><summary>Разделы инструкции</summary><ol>${steps.map(s=>`<li><a href="#guide-${s.n}">${s.title}</a></li>`).join('')}</ol></details></section><div class="tutorial-steps">${steps.map((s,i)=>`<article id="guide-${s.n}" class="tutorial-step"><div class="tutorial-text"><span class="eyebrow">${i+1} / ${steps.length}</span><h2>${s.title}</h2><p>${s.text}</p><button class="primary" ${s.flow?'data-guide-flow':`data-guide-page="${s.page}"`}>${s.button} →</button></div><figure><img src="${s.image.startsWith('data:')?s.image:'./'+s.image}" alt="${s.alt}" loading="lazy"><figcaption>${s.caption}</figcaption></figure>${s.n==='03'?'<figure><img src="./tutorial-categories.png" alt="Категории расходов с пиктограммами и лимитами" loading="lazy"><figcaption>Настройки → Категории расходов</figcaption></figure>':s.n==='06'?'<figure><img src="./tutorial-goaledit.png" alt="Редактирование цели со сроком и подтверждением корректировки накоплений" loading="lazy"><figcaption>Карточка цели → редактирование</figcaption></figure>':''}</article>`).join('')}</div><div class="note tutorial-note">Скриншоты показывают текущий интерфейс на вымышленных данных. Напоминания работают, пока приложение открыто и браузер разрешает уведомления.</div>`;
  app.querySelectorAll('[data-guide-page]').forEach(b=>b.onclick=()=>{page=b.dataset.guidePage;render();window.scrollTo(0,0);});
  $('[data-guide-flow]').onclick=()=>{if(pendingMonth()){toast('Сначала завершите предыдущий месяц.');return;}dailyFlow();};
}

function goPage(next){pageFlow=null;page=next;render();window.scrollTo(0,0);}
function render(){
 if(pageFlow&&$('#page-form'))return;
 renderedDay=dateKey();
 if(!state)return;
 $('#header-tools')?.remove();
 if(needsSetup()){if(!setupDraft)startSetup();else drawSetup();return;}
 const header=document.querySelector('.header');
 header.insertAdjacentHTML('beforeend',`<div id="header-tools"><span class="header-date">${dateNow().toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}</span><button class="icon-button" id="daily-start" aria-label="Расходы за день">${pictogram('diary')}</button><button class="icon-button" id="settings-shortcut" aria-label="Настройки">${pictogram('settings')}</button></div>`);
 $('#daily-start').disabled=!!pendingMonth();$('#daily-start').onclick=dailyFlow;$('#settings-shortcut').onclick=()=>goPage('settings');
 const labels={home:'Обзор',goals:'Цели',history:'История'};
 const navPage=(pageFlow?.origin||page)==='history-full'?'history':(pageFlow?.origin||page);
 app.innerHTML=`<div id="content"></div><nav class="bottom-nav" aria-label="Основное меню">${Object.entries(labels).map(([id,name])=>`<button data-page="${id}" ${navPage===id?'aria-current="page"':''} class="${navPage===id?'active':''}">${name}</button>`).join('')}</nav>`;
 app.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>goPage(b.dataset.page));
 ({home,categories,goals,history:transactionHistory,'history-full':()=>transactionHistory(true),settings,tags:tagSettings,notifications:notificationSettings,account:accountSettings,members:householdSettings,tutorial,detail:goalDetail,closing:monthClosing})[page]?.();remind();
}
function ring(g,large=false){const percent=Math.max(0,Math.min(100,Math.round(g.saved/g.target*100)));return `<div class="ring ${large?'large-ring':''}" role="img" aria-label="Накоплено ${percent}%"><svg viewBox="0 0 44 44" aria-hidden="true"><circle class="track" cx="22" cy="22" r="18"/><circle class="fill" cx="22" cy="22" r="18" pathLength="100" stroke-dasharray="${percent} 100"/></svg><span>${percent}%</span></div>`;}
let selectedGoal=null,goalOrigin='goals';
function goalRows(){return visibleGoals().length?visibleGoals().map(g=>`<div class="goal-sort-row" data-sort-id="${esc(g.id)}"><button type="button" class="goal-drag-handle" aria-label="Переместить цель ${esc(g.name)}" aria-describedby="goal-sort-help" ${visibleGoals().length<2?'disabled':''}><span aria-hidden="true">⠿</span></button><button class="goal-row" data-goal-detail="${esc(g.id)}">${ring(g)}<span class="grow"><strong>${esc(g.name)}</strong><small>${esc(goalOwner(g))}</small><small>${rub(g.saved)} из ${rub(g.target)}${g.completed?" · Завершена":""}</small></span></button><button type="button" class="goal-open" data-goal-open="${esc(g.id)}" aria-label="Открыть цель ${esc(g.name)}"><span aria-hidden="true">›</span></button></div>`).join(''):`<button class="add-row" id="empty-add-goal"><span class="plus-disc" aria-hidden="true">+</span><span><strong>Добавить цель</strong><small>На что хотите накопить?</small></span></button>`;}
function bindGoalRows(){app.querySelectorAll('[data-goal-detail],[data-goal-open]').forEach(b=>b.onclick=()=>{selectedGoal=b.dataset.goalDetail||b.dataset.goalOpen;goalOrigin=page;goPage('detail');});if($('#empty-add-goal'))$('#empty-add-goal').onclick=()=>goalForm();}
function bindGoalSorting(){
 const root=$('#goal-list');if(!root)return;let drag=null,saving=false,suppressUntil=0;
 const rows=()=>[...root.querySelectorAll('.goal-sort-row')],order=()=>rows().map(r=>r.dataset.sortId);
 const announce=text=>{if($('#goal-sort-status'))$('#goal-sort-status').textContent=text;};
 async function save(ids,focusId){
  if(saving)return;saving=true;const queue=[...ids],merged=state.goals.map(g=>goalVisible(g)?queue.shift():g.id);
  const controls=[...document.querySelectorAll('#goal-list button,#header-tools button,.bottom-nav button,#new-goal,#allocate')].map(el=>({el,disabled:el.disabled}));controls.forEach(x=>x.el.disabled=true);root.setAttribute('aria-busy','true');announce('Сохраняем порядок…');
  try{await action('goal_order',{ids:merged});announce('Порядок целей сохранён');}
  catch(e){if(page==='goals')goPage('goals');toast(e.message);}
  finally{saving=false;controls.forEach(x=>{if(x.el.isConnected)x.el.disabled=x.disabled;});root.removeAttribute('aria-busy');[...document.querySelectorAll('.goal-sort-row')].find(r=>r.dataset.sortId===focusId)?.querySelector('.goal-drag-handle')?.focus({preventScroll:true});}
 }
 function move(id,delta){if(saving||drag)return;const ids=order(),i=ids.indexOf(id),j=i+delta;if(i<0||j<0||j>=ids.length)return;[ids[i],ids[j]]=[ids[j],ids[i]];const nodes=new Map(rows().map(r=>[r.dataset.sortId,r]));ids.forEach(id=>root.append(nodes.get(id)));save(ids,id);}
 function finish(cancel=false){
  if(!drag)return;const d=drag;drag=null;clearTimeout(d.timer);cancelAnimationFrame(d.frame);window.removeEventListener('pointermove',onMove);window.removeEventListener('pointerup',onUp);window.removeEventListener('pointercancel',onCancel);window.removeEventListener('keydown',onKey);window.removeEventListener('blur',onCancel);
  window.removeEventListener('touchmove',onTouchMove);window.removeEventListener('touchend',onTouchEnd);window.removeEventListener('touchcancel',onCancel);if(d.started)suppressUntil=Date.now()+400;d.ghost?.remove();d.row.classList.remove('is-dragging','is-holding');document.body.classList.remove('sorting-goals');if(!root.isConnected)return;
  if(cancel){const nodes=new Map(rows().map(r=>[r.dataset.sortId,r]));d.before.forEach(id=>root.append(nodes.get(id)));announce('Перемещение отменено');return;}
  if(d.started){const ids=order();if(ids.some((id,i)=>id!==d.before[i]))save(ids,d.row.dataset.sortId);else announce('Порядок не изменён');}
 }
 function frame(){
  if(!drag?.started)return;const d=drag;if(!root.isConnected){finish(true);return;}
  const top=document.querySelector('.header').getBoundingClientRect().bottom+28,bottom=window.innerHeight-(document.querySelector('.bottom-nav')?.getBoundingClientRect().height||0)-36;
  if(d.y<top)window.scrollBy(0,-Math.min(12,(top-d.y)/4));else if(d.y>bottom)window.scrollBy(0,Math.min(12,(d.y-bottom)/4));
  d.ghost.style.top=(d.y-d.offset)+'px';const target=rows().find(r=>r!==d.row&&d.y<r.getBoundingClientRect().top+r.getBoundingClientRect().height/2);
  if(target){if(d.row.nextElementSibling!==target)root.insertBefore(d.row,target);}else if(d.row!==root.lastElementChild)root.append(d.row);
  d.frame=requestAnimationFrame(frame);
 }
 function start(){
  if(!drag||drag.started)return;const d=drag,r=d.row.getBoundingClientRect();d.row.classList.remove('is-holding');d.started=true;d.offset=Math.min(r.height,Math.max(0,d.startY-r.top));d.ghost=d.row.cloneNode(true);d.ghost.classList.add('goal-drag-ghost');d.ghost.setAttribute('aria-hidden','true');d.ghost.inert=true;d.ghost.style.cssText=`left:${r.left}px;top:${r.top}px;width:${r.width}px`;document.body.append(d.ghost);d.row.classList.add('is-dragging');document.body.classList.add('sorting-goals');announce('Перемещайте цель. Escape — отмена.');frame();
 }
 function onMove(e){if(!drag||e.pointerId!==drag.pointerId)return;if(drag.whole&&!drag.started){if(Math.hypot(e.clientY-drag.startY,e.clientX-drag.startX)>8){suppressUntil=Date.now()+400;finish(true);}return;}e.preventDefault();drag.y=e.clientY;if(Math.abs(e.clientY-drag.startY)>6)start();}
 function onUp(e){if(drag&&e.pointerId===drag.pointerId)finish();}
 function onCancel(){finish(true);}
 function onKey(e){if(e.key==='Escape'){e.preventDefault();finish(true);}}
 function begin(row,e,whole=false,touch=false){
  if(saving||drag||rows().length<2||(!touch&&e.button!==0))return;
  const point=touch?e.touches[0]:e;drag={row,pointerId:touch?point.identifier:e.pointerId,startX:point.clientX,startY:point.clientY,y:point.clientY,before:order(),started:false,whole};
  if(whole)row.classList.add('is-holding');drag.timer=setTimeout(start,whole?2000:180);
  if(touch){window.addEventListener('touchmove',onTouchMove,{passive:false});window.addEventListener('touchend',onTouchEnd);window.addEventListener('touchcancel',onCancel);}
  else{window.addEventListener('pointermove',onMove,{passive:false});window.addEventListener('pointerup',onUp);window.addEventListener('pointercancel',onCancel);}
  window.addEventListener('keydown',onKey);window.addEventListener('blur',onCancel);
 }
 function onTouchMove(e){if(!drag)return;const t=[...e.touches].find(t=>t.identifier===drag.pointerId);if(!t||e.touches.length!==1){finish(true);return;}if(!drag.started){if(Math.hypot(t.clientY-drag.startY,t.clientX-drag.startX)>8){suppressUntil=Date.now()+400;finish(true);}return;}e.preventDefault();drag.y=t.clientY;}
 function onTouchEnd(e){if(drag&&[...e.changedTouches].some(t=>t.identifier===drag.pointerId))finish();}
 root.addEventListener('click',e=>{if(drag?.started||Date.now()<suppressUntil){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
 rows().forEach(row=>{
  const handle=$('.goal-drag-handle',row),id=row.dataset.sortId;
  handle.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();handle.focus({preventScroll:true});begin(row,e);};
  handle.onkeydown=e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();move(id,e.key==='ArrowUp'?-1:1);}};
  row.onpointerdown=e=>{if(e.target.closest('.goal-drag-handle')||e.pointerType==='touch')return;begin(row,e,true);};
  row.addEventListener('touchstart',e=>{if(e.target.closest('.goal-drag-handle')||e.touches.length!==1)return;begin(row,e,true,true);},{passive:true});
  row.oncontextmenu=e=>e.preventDefault();
 });
}
function categorySummary(records,limits=false){
 const groups=new Map();
 if(limits)state.categories.filter(c=>!c.archived).forEach(c=>groups.set(c.id,{id:c.id,name:c.name,icon:itemIcon(c),limit:c.limit,total:0}));
 for(const t of records){const key=t.category||'uncategorized',c=state.categories.find(c=>c.id===key);if(!groups.has(key))groups.set(key,{id:key,name:c?.name||t.category_name||'Без категории',icon:c?itemIcon(c):'categories',limit:c?.limit,total:0});groups.get(key).total+=t.amount;}
 if(!groups.size)return '<p class="empty">Пока нет расходов по категориям.</p>';
 const total=records.reduce((sum,t)=>sum+t.amount,0);
 return [...groups.values()].sort((a,b)=>b.total-a.total).map(c=>`<div class="category-summary-row"><div class="row"><strong class="item-heading"><span class="category-mini" style="${categoryColorStyle(c)}">${pictogram(c.icon)}</span>${esc(c.name)}</strong><strong>${rub(c.total)}</strong></div>${limits?`<small>${c.limit==null?'Лимит не задан':`Лимит ${rub(c.limit)} в месяц · ${c.total>c.limit?'превышен на '+rub(c.total-c.limit):'осталось '+rub(c.limit-c.total)}`}</small>${c.limit>0?`<progress max="${c.limit}" value="${Math.min(c.total,c.limit)}" aria-label="Использовано лимита: ${esc(c.name)}"></progress>`:''}`:`<small>${total?Math.round(c.total/total*100):0}% расходов за период</small>`}</div>`).join('');
}
// History uses consecutive calendar months, including months without records.
const historyMonthName=value=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(new Date(value+'-01T12:00:00')).replace(/ г\.$/,'').replace(/^./,c=>c.toLocaleUpperCase('ru-RU'));
function historyMonthOptions(){
 const keys=[dateKey().slice(0,7),state.month,state.opening?.month,...state.transactions.map(t=>t.date.slice(0,7))].filter(v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(v||'')).sort();
 const serial=value=>Number(value.slice(0,4))*12+Number(value.slice(5))-1,first=serial(keys[0]),last=serial(keys.at(-1));
 return Array.from({length:last-first+1},(_,i)=>{const n=last-i;return String(Math.floor(n/12)).padStart(4,'0')+'-'+String(n%12+1).padStart(2,'0');});
}
let selectedHistoryMonth=null;
const historySelection={kind:'',member:'',stats:'month'};
let historyPreviewScroll=0;
function spendingStatistics(){
 const end=dateKey(),today=new Date(end+'T12:00:00'),week=new Date(today);week.setDate(today.getDate()-(today.getDay()+6)%7);
 const local=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
 const period=$('#stats-period').value,start=period==='week'?local(week):period==='year'?end.slice(0,4)+'-01-01':selectedHistoryMonth+'-01';
 const finish=period==='month'?selectedHistoryMonth+'-31':end;
 const records=state.transactions.filter(t=>t.kind==='expense'&&t.date>=start&&t.date<=finish&&actorMatches(t));
 $('#stats-range').textContent=period==='month'?'Выбранный месяц истории':`${start} — ${end}`;
 $('#stats-total').textContent=rub(records.reduce((a,t)=>a+t.amount,0));
 $('#stats-categories').innerHTML=categorySummary(records);
 $('#stats-note').textContent='По подробным расходам из месячного бюджета. Начальные расходы без категории и расходы из целей сюда не входят.';
}
function home(){
 const d=pendingMonth()?new Date(state.month+'-01T12:00:00'):dateNow(),days=new Date(d.getFullYear(),d.getMonth()+1,0).getDate()-d.getDate()+1,weekly=Math.round(Math.max(0,state.balance)/days*Math.min(7,days));
 const month=d.toLocaleDateString('ru-RU',{month:'long'}),next=new Date(d.getFullYear(),d.getMonth()+1,1).toLocaleDateString('ru-RU',{month:'long'}),last=new Date(d.getFullYear(),d.getMonth()+1,0).toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
 $('#content').innerHTML=`<h1>Деньги под рукой</h1>${pendingMonth()?`<section class="note" role="status"><strong>Завершить месяц · ${esc(historyMonthName(state.month))}</strong><p>Проверьте распределение и перенесите остатки. До завершения новые доходы и расходы недоступны.</p><button id="close-month-start" class="primary">Завершить месяц</button></section>`:state.manual_month_close&&state.budget-state.balance-monthSpent()>0?`<p class="note" role="status">На бюджет месяца не хватает ${rub(state.budget-state.balance-monthSpent())}. Новые поступления пополняют резерв следующего месяца.</p>`:""}<section class="hero ${state.balance<0?'negative':''}"><div class="muted">Осталось на ${month}</div><div class="big">${rub(state.balance).replace('-','−')}</div><p class="muted">из бюджета ${rub(state.budget)} · до ${last}</p>${pendingMonth()?'<p>Остатки прошлого месяца ждут завершения.</p>':state.balance>=0?`<div class="guides"><div><span class="muted">На неделю</span><strong>${rub(Math.floor(weekly/100)*100)}</strong></div><div><span class="muted">На день</span><strong>${rub(Math.floor(state.balance/days/100)*100)}</strong></div></div>`:'<p>Расходы превысили остаток месяца. Перерасход уменьшит доступную сумму следующего месяца. Накопления сохраняются.</p><button id="overspent-budget" class="quiet">Изменить бюджет →</button>'}<div class="actions"><button class="primary" id="add-expense">− Расход</button><button id="add-income">+ Доход</button></div></section><section class="home-funds" aria-label="Резерв и свободные деньги"><div class="row reserve-summary"><span>На ${next}</span><strong>${rub(state.reserve)}</strong></div><div class="free-funds"><div><span class="muted">Свободно на цели</span><strong>${rub(state.free)}</strong></div><button id="home-allocate" class="primary" ${canAllocate()?'':'disabled'}>Распределить</button></div></section>${!pendingMonth()&&state.closing_audit?.at(-1)?.income<state.budget?`<p class="note">В прошлом месяце заработано ${rub(state.closing_audit.at(-1).income)} — меньше месячного бюджета.${state.budget-state.balance-monthSpent()>0?'':' Прежние остатки покрывают этот месяц.'}</p>`:''}<section class="category-overview"><h2>Расходы по категориям</h2><p class="muted">За ${month} · месячные лимиты</p>${categorySummary(state.transactions.filter(t=>t.kind==='expense'&&t.date.startsWith(state.month)),true)}${state.opening?.month===state.month&&state.opening.spent?`<p class="muted">Ещё ${rub(state.opening.spent)} потрачено до начала подробного учёта, без категории.</p>`:''}</section>`;
 if($('#close-month-start'))$('#close-month-start').onclick=()=>goPage('closing');$('#add-expense').disabled=!!pendingMonth();$('#add-income').disabled=!!pendingMonth();$('#add-expense').onclick=()=>expense();$('#add-income').onclick=income;if($('#home-allocate'))$('#home-allocate').onclick=allocate;if($('#overspent-budget'))$('#overspent-budget').onclick=budgetSheet;bindGoalRows();
}
function goals(){
 $('#content').innerHTML=`<div class="topline"><h1>Ваши цели</h1>${visibleGoals().length?'<button id="new-goal" class="icon-button" aria-label="Добавить цель">+</button>':''}</div><details class="goal-sort-disclosure"><summary>Как поменять порядок целей</summary><p class="muted" id="goal-sort-help">Выше в списке — выше приоритет. Перетаскивайте за ручку слева или удерживайте строку 2 секунды. Справа — переход к цели. На ручке работают клавиши ↑ и ↓.</p></details><section class="goals-summary" aria-label="Ваши накопления"><span class="muted">Накоплено в целях</span><div class="number">${rub(visibleGoals().reduce((sum,g)=>sum+g.saved,0))}</div></section><div class="free-funds"><div><span class="muted">Свободно на цели</span><strong>${rub(state.free)}</strong></div>${canAllocate()?'<button id="allocate" class="primary">Распределить →</button>':''}</div><div id="goal-list">${goalRows()}</div><p class="sr-only" id="goal-sort-status" role="status" aria-live="polite"></p>`;
 if($('#new-goal'))$('#new-goal').onclick=()=>goalForm();if($('#allocate'))$('#allocate').onclick=allocate;bindGoalRows();bindGoalSorting();
}
function goalDetail(){
 const g=state.goals.find(g=>g.id===selectedGoal);if(!g||!goalVisible(g)){goPage('goals');return;}
 const history=state.transactions.filter(t=>(t.goal_id?t.goal_id===g.id:t.goal_name===g.name)&&!t.reserve_transfer).slice().reverse();
 $('#content').innerHTML=`<div class="topline"><button class="quiet" id="goal-back">← Назад</button><button class="icon-button" id="goal-edit" aria-label="Редактировать цель">${pictogram('edit')}</button></div><div class="goal-detail"><h1>${esc(g.name)}</h1><p class="muted">${esc(goalOwner(g))}</p>${ring(g,true)}<div class="number">${rub(g.saved)}</div><p class="muted">из ${rub(g.target)}</p><p>${g.saved>=g.target?'Цель достигнута':'Осталось '+rub(g.target-g.saved)}</p>${supported('goal_metadata')?`<p class="muted">${g.deadline?`Срок: ${esc(g.deadline)}${g.deadline<dateKey()&&!g.completed?' · прошёл, измените или уберите его':''}`:'Без срока'}</p>${g.saved>=g.target||g.completed?'<button id="goal-complete">'+(g.completed?'Вернуть в активные':'Завершить цель')+'</button>':''}`:''}<button id="goal-topup" class="primary" ${canAllocate()&&!g.completed?'':'disabled'}>Пополнить</button><p class="muted">Доступно ${rub(state.free)}</p></div><h2>История цели</h2>${transactions(history)}${(state.goal_adjustments||[]).filter(e=>e.goal_id===g.id).map(e=>`<div class="row"><span>Корректировка · ${esc(e.date)}</span><span>${rub(e.before)} → ${rub(e.after)}</span></div>`).join('')}<button id="goal-spend" ${g.saved?'':'disabled'}>Расход из накоплений</button>`;

 if($('#goal-complete'))$('#goal-complete').onclick=async()=>{try{await action('goal',{id:g.id,name:g.name,target:g.target,completed:!g.completed});}catch(e){toast(e.message);}};
 $('#goal-back').onclick=()=>goPage(goalOrigin);$('#goal-edit').onclick=()=>goalForm(g);$('#goal-spend').onclick=()=>goalExpense(g);
 $('#goal-topup').onclick=()=>open('Пополнить цель',`<p>${esc(g.name)} · доступно ${rub(state.free)}</p>`+amountField(),()=>action('allocate',{allocations:{[g.id]:money($('#amount').value)}}));
}
function budgetSheet(){open('Бюджет на месяц',`<p class="muted">При повышении бюджета недостающая сумма берётся из резерва. Сохрани ту же сумму, чтобы пополнить уже повышенный бюджет.</p><label for="budget">Сумма, ₽</label><input id="budget" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" value="${state.budget/100}" required>`,()=>action('budget',{amount:money($('#budget').value)}));}
function settings(){
 $('#content').innerHTML=`<h1>Настройки</h1>${supported('household')?`<button class="menu-row" id="members-menu">${pictogram('heart')}<span>Участники<small>${esc(activeMember()?.name||(sharedView()?'Общий просмотр':'Выбрать участника на этом устройстве'))}</small></span><span>›</span></button>`:''}<button class="menu-row" id="budget-menu">${pictogram('wallet')}<span>Бюджет на месяц<small>${rub(state.budget)}</small></span><span>›</span></button><button class="menu-row" id="categories-menu">${pictogram('categories')}<span>Категории расходов<small>${state.categories.length} категорий</small></span><span>›</span></button><button class="menu-row" id="tags-menu">${pictogram('edit')}<span>Теги расходов<small>Добавить или удалить подсказки</small></span><span>›</span></button><button class="menu-row" id="notifications-menu">${pictogram("sun")}<span>Уведомления<small>Итоги дня и начало месяца</small></span><span>›</span></button><details class="account-options"><summary>Аккаунт и дополнительные настройки</summary><button id="account-menu">Начальные расходы и напоминания</button><button id="tutorial-menu">Как пользоваться</button><button id="logout-menu" ${window.KOPIT_DEMO?'hidden':''}>Выйти из аккаунта</button></details>`;
 if($('#members-menu'))$('#members-menu').onclick=()=>goPage('members');
 $('#tags-menu').onclick=()=>goPage('tags');
 $('#notifications-menu').onclick=()=>goPage('notifications');$('#budget-menu').onclick=budgetSheet;$('#categories-menu').onclick=()=>goPage('categories');$('#account-menu').onclick=()=>goPage('account');$('#tutorial-menu').onclick=()=>goPage('tutorial');$('#logout-menu').onclick=()=>$('#logout').click();
}

function transactions(list){
 list=list.filter(goalTransactionVisible);
 if(!list.length)return '<div class="empty">Пока тихо.<br>Запишите первый доход или расход.</div>';
 let lastDate='';return list.map(t=>{const yesterday=dateNow();yesterday.setDate(yesterday.getDate()-1);const yesterdayKey=`${yesterday.getFullYear()}-${String(yesterday.getMonth()+1).padStart(2,'0')}-${String(yesterday.getDate()).padStart(2,'0')}`;const date=t.date===dateKey()?'Сегодня':t.date===yesterdayKey?'Вчера':new Date(t.date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long'});const heading=lastDate!==t.date?`<h3 class="history-day">${esc(date)}</h3>`:'';lastDate=t.date;
 return `${heading}<div class="row ${t.kind==='income'?'income':''}"><div><strong>${esc(t.kind==='income'?'Доход':t.kind==='expense'?t.category_name:t.kind==='allocation'?(t.reserve_transfer?'В резерв: ':'В цель: ')+t.goal_name:'Из цели: '+t.goal_name)}</strong>${members().length?`<small class="transaction-member">${esc(members().find(m=>m.id===state.household?.actors?.[t.id])?.name||'Без участника')}</small>`:''}${t.kind==='expense'&&t.tags?.length?`<div class="expense-tags" aria-label="Теги расхода">${t.tags.map(tag=>`<span class="tag">${esc(tag)}</span>`).join('')}</div>`:''}</div><span class="sum">${t.kind==='income'?'+':t.kind==='allocation'?'+':'−'}${rub(t.amount)}</span></div>`;}).join('');
}
function categories(){$('#content').innerHTML=`<div class="topline"><h1>Расходы по категориям</h1><button class="primary" id="new-category">+ Категория</button></div><p class="muted">Лимиты: ${rub(state.categories.reduce((a,c)=>a+(c.limit||0),0))} из ${rub(state.budget)}. Категория может быть без лимита.</p><div class="card">${state.categories.length?state.categories.map(c=>{const used=state.transactions.filter(t=>t.kind==='expense'&&t.category===c.id&&t.date.startsWith(state.month)).reduce((a,t)=>a+t.amount,0);return `<div class="row"><div><h3 class="item-heading"><span class="category-mini" style="${categoryColorStyle(c)}">${pictogram(itemIcon(c))}</span>${esc(c.name)}</h3><small>${c.limit===null?'Без лимита':used>c.limit?`Лимит превышен на ${rub(used-c.limit)}`:`Осталось ${rub(c.limit-used)} из ${rub(c.limit)}`}</small><div class="tags">${c.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div></div><div><span class="sum">${rub(used)}</span><button class="quiet" data-category="${c.id}">Изменить</button>${supported('category_archive')?`<button class="quiet" data-archive-category="${esc(c.id)}">${c.archived?'Вернуть':'Архивировать'}</button>`:''}</div></div>`;}).join(''):'<div class="empty">Создайте свои категории: например, еда, жильё или машина.<br>Теги добавляются при записи расхода.</div>'}</div>`;app.querySelectorAll('[data-archive-category]').forEach(b=>b.onclick=async()=>{const c=state.categories.find(c=>c.id===b.dataset.archiveCategory);b.disabled=true;try{await action('category_archive',{id:c.id,archived:!c.archived});}catch(e){toast(e.message);b.disabled=false;}});$('#new-category').onclick=()=>categoryForm();app.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>categoryForm(state.categories.find(c=>c.id===b.dataset.category)));}
function transactionHistory(full=false){
  const months=historyMonthOptions();
  if(!months.includes(selectedHistoryMonth))selectedHistoryMonth=months[0];
  const filters=[['','Все','Все операции за выбранный месяц'],['income','Доходы','Поступления от клиентов'],['allocation','В цели','Распределено по целям за выбранный месяц'],['reserve','В резерв','Переводы в резерв за выбранный месяц'],['expense','Расходы','Расходы из месячного бюджета'],['goal_expense','Из целей','Расходы из накоплений на цели']];
  let kind=historySelection.kind;
  $('#content').innerHTML=`${full?'<button type="button" id="history-back" class="quiet flow-back">Назад к итогам</button>':''}<div class="topline"><h1>${full?'Вся история':'История'}</h1></div><div class="history-filters"><div class="history-month-control" role="group" aria-label="Выбор месяца"><button type="button" id="history-prev" class="icon-button" aria-label="Предыдущий месяц"><svg class="pictogram" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg></button><span id="history-month-label" class="history-month-label" role="status" aria-live="polite">${historyMonthName(selectedHistoryMonth)}</span><button type="button" id="history-next" class="icon-button" aria-label="Следующий месяц"><svg class="pictogram" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg></button></div>${members().length?`<select id="history-member" aria-label="Участник истории"><option value="">Все участники</option><option value="unassigned">Без участника</option>${members().map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>`:''}</div><div class="history-totals"><div><span class="muted">Расходы</span><strong id="history-expense-sum"></strong></div><div><span class="muted">Доходы</span><strong id="history-income-sum"></strong></div></div><p id="history-opening-note" class="muted"></p><section class="goal-allocation-history" aria-label="Распределение по целям за месяц"><h2>В цели за месяц</h2><strong id="history-goal-sum" class="number"></strong><div id="history-goal-breakdown"></div><p id="history-reserve-sum" class="muted"></p></section><section class="spending-statistics"><div class="section-title"><h2>Статистика расходов</h2><select id="stats-period" aria-label="Период статистики"><option value="month">Месяц</option><option value="week">Неделя</option><option value="year">Год</option></select></div><p id="stats-range" class="muted"></p><strong id="stats-total" class="number"></strong><div id="stats-categories"></div><p id="stats-note" class="muted"></p></section><div class="history-tabs" role="tablist" aria-label="Виды операций">${filters.map(([id,name],i)=>`<button id="history-tab-${i}" type="button" role="tab" data-history-kind="${id}" aria-selected="${i===0}" aria-controls="history-list" tabindex="${i===0?0:-1}">${name}</button>`).join('')}</div><div class="history-summary"><p id="history-description"></p><strong id="history-total"></strong></div><div class="card" id="history-list" role="tabpanel" aria-labelledby="history-tab-0"></div><button type="button" id="history-more" class="history-more" hidden>Подробнее история</button>`;
  if($('#history-member'))$('#history-member').value=historySelection.member;
  $('#stats-period').value=historySelection.stats;
  const update=()=>{
    historySelection.kind=kind;historySelection.member=$('#history-member')?.value||'';
    $('#history-month-label').textContent=historyMonthName(selectedHistoryMonth);
    const monthIndex=months.indexOf(selectedHistoryMonth);
    $('#history-prev').disabled=monthIndex===months.length-1;
    $('#history-next').disabled=monthIndex===0;
    const list=state.transactions.filter(t=>t.date.startsWith(selectedHistoryMonth)&&goalTransactionVisible(t)&&actorMatches(t)&&(!kind||(kind==='reserve'?t.kind==='allocation'&&t.reserve_transfer:kind==='allocation'?t.kind==='allocation'&&!t.reserve_transfer:t.kind===kind))).reverse();
    const month=selectedHistoryMonth,all=state.transactions.filter(t=>t.date.startsWith(month)&&goalTransactionVisible(t)&&actorMatches(t));
    $('#history-expense-sum').textContent=rub(all.filter(t=>t.kind==='expense').reduce((a,t)=>a+t.amount,0)+((!$('#history-member')?.value||$('#history-member')?.value==='unassigned')&&state.opening?.month===month?state.opening.spent:0));
    const opening=(!$('#history-member')?.value||$('#history-member')?.value==='unassigned')&&state.opening?.month===month?state.opening.spent:0;$('#history-opening-note').textContent=opening?`В расходах учтено ${rub(opening)} до начала подробных записей.`:'';
    $('#history-income-sum').textContent=rub(all.filter(t=>t.kind==='income').reduce((a,t)=>a+t.amount,0));
    const allocated=all.filter(t=>t.kind==='allocation'&&!t.reserve_transfer),groups=new Map();
    for(const t of allocated){const key=t.goal_id||t.goal_name;const group=groups.get(key)||{name:state.goals.find(g=>g.id===t.goal_id)?.name||t.goal_name||'Цель',total:0};group.total+=t.amount;groups.set(key,group);}
    $('#history-goal-sum').textContent=rub(allocated.reduce((sum,t)=>sum+t.amount,0));
    $('#history-goal-breakdown').innerHTML=groups.size?[...groups.values()].sort((a,b)=>b.total-a.total).map(g=>`<div class="row"><span>${esc(g.name)}</span><strong>${rub(g.total)}</strong></div>`).join(''):'<p class="muted">За выбранный месяц пополнений целей пока нет.</p>';
    const reserveTotal=all.filter(t=>t.kind==='allocation'&&t.reserve_transfer).reduce((sum,t)=>sum+t.amount,0);
    $('#history-reserve-sum').textContent=`Отдельно в резерв: ${rub(reserveTotal)}. В сумму по целям не входит.`;

    const ordered=list.slice().sort((a,b)=>b.date.localeCompare(a.date)),shown=full?ordered:ordered.slice(0,10);
    $('#history-list').innerHTML=transactions(shown);$('#history-more').hidden=full||ordered.length<=10;if(supported('history_edit')){const rows=[...$('#history-list').querySelectorAll('.row')];rows.forEach((row,i)=>{const t=shown[i];if(!['income','expense'].includes(t.kind))return;const b=document.createElement('button');b.className='quiet icon-button';b.innerHTML=pictogram('edit');b.setAttribute('aria-label','Изменить '+(t.kind==='income'?'доход':'расход')+' '+rub(t.amount));b.onclick=()=>editTransaction(t);const controls=document.createElement('div');controls.className='history-row-actions';b.id='edit-'+t.id;controls.append(b);if(t.kind==='expense'){const remove=document.createElement('button');remove.id='delete-'+t.id;remove.className='quiet icon-button';remove.innerHTML=pictogram('trash');remove.setAttribute('aria-label','Удалить расход '+rub(t.amount));remove.onclick=()=>confirmDeleteTransaction(t);controls.append(remove);}row.append(controls);});const deleted=(state.transaction_audit||[]).filter(e=>e.kind==='transaction_delete'&&!e.restored&&e.transaction.date.startsWith(selectedHistoryMonth)).at(-1);if(deleted){const b=document.createElement('button');b.textContent='Отменить последнее удаление';b.onclick=async()=>{try{await action('transaction_restore',{audit_id:deleted.id});}catch(e){toast(e.message);}};$('#history-list').prepend(b);}}
    $('#history-description').textContent=!full&&ordered.length>10?'Последние 10 операций':filters.find(f=>f[0]===kind)[2];
    $('#history-total').textContent=kind?rub(list.reduce((a,t)=>a+t.amount,0)):`${list.length} ${{one:'операция',few:'операции',many:'операций',other:'операции'}[new Intl.PluralRules('ru-RU').select(list.length)]}`;
    app.querySelectorAll('[data-history-kind]').forEach((b,i)=>{const active=b.dataset.historyKind===kind;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active)$('#history-list').setAttribute('aria-labelledby',`history-tab-${i}`);});
  };
  // Operations are the primary task; keep the full statistics below the list.
  $('#content').append($('.goal-allocation-history'),$('.spending-statistics'));
  $('.goal-allocation-history').hidden=full;$('.spending-statistics').hidden=full;
  $('#history-more').onclick=()=>{historyPreviewScroll=window.scrollY;goPage('history-full');$('#history-back').focus({preventScroll:true});};
  if($('#history-back'))$('#history-back').onclick=()=>{goPage('history');window.scrollTo(0,historyPreviewScroll);$('#history-more').focus({preventScroll:true});};
  const tabs=[...app.querySelectorAll('[data-history-kind]')];
  tabs.forEach((b,i)=>{
    b.onclick=()=>{kind=b.dataset.historyKind;update();};
    b.onkeydown=e=>{let next;if(e.key==='ArrowRight')next=(i+1)%tabs.length;else if(e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();tabs[next].click();tabs[next].focus();};
  });
  if($('#history-member'))$('#history-member').onchange=()=>{update();spendingStatistics();};
 const changeMonth=delta=>{const i=months.indexOf(selectedHistoryMonth),next=months[i+delta];if(!next)return;selectedHistoryMonth=next;update();spendingStatistics();};
 $('#history-prev').onclick=()=>changeMonth(1);$('#history-next').onclick=()=>changeMonth(-1);
 $('#stats-period').onchange=()=>{historySelection.stats=$('#stats-period').value;spendingStatistics();};update();spendingStatistics();
}
function accountSettings(){$('#content').innerHTML=`<div class="settings"><h1>Ваши правила</h1><section class="card"><h2>Зарплата самому себе</h2><p class="muted">При повышении бюджета недостающая сумма берётся из резерва. Сохрани ту же сумму, чтобы пополнить уже повышенный бюджет.</p><form id="budget-form"><label for="budget">Сумма, ₽</label><input id="budget" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" value="${state.budget/100}" required><div class="form-actions"><button class="primary">Сохранить бюджет</button></div></form></section><section class="card"><h2>Расходы до начала учёта</h2><p class="muted">Осталось без подробных записей: ${rub(state.opening?.month===state.month?state.opening.spent:0)}. Подробная запись заменяет часть этой суммы без повторного списания.</p><button id="opening-edit">Указать или исправить сумму</button><button id="opening-details" ${(state.opening?.month===state.month?state.opening.spent:0)>0?'':'disabled'}>Заменить часть подробной записью</button></section><section class="card"><h2>Меню</h2><label><input id="icons-only" type="checkbox" ${state.appearance?.icons_only?'checked':''}>Только пиктограммы, без подписей</label><p class="muted">Подписи помогают освоиться. Можно оставить только значки, когда привыкнете.</p></section><section class="card"><h2>Аккаунт</h2><p>${esc(email)}</p><p class="muted">Валюта — рубли. Финансовый день — по московскому времени. ${window.KOPIT_DEMO?'Это демонстрация. Данные не сохраняются и не отправляются на сервер.':'Данные хранятся на сервере; входите в этот аккаунт с других устройств.'}</p><button id="export">Скачать свои данные</button></section></div>`;$('#opening-details').onclick=()=>expense(true);$('#opening-edit').onclick=()=>open('Начальные расходы',`<p>Укажите общую сумму расходов до начала учёта за текущий месяц. Коррекция изменит остаток на разницу; существующие подробные записи сохранятся.</p><label for="opening-amount">Сумма, ₽</label><input id="opening-amount" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" value="${(state.opening?.month===state.month?state.opening.spent:0)/100}" required>`,()=>action('opening_set',{amount:money($('#opening-amount').value)}));$('#budget-form').onsubmit=async e=>{e.preventDefault();try{await action('budget',{amount:money($('#budget').value)});toast('Бюджет сохранён');}catch(err){toast(err.message);}};$('#icons-only').onchange=async()=>{try{await action('appearance',{icons_only:$('#icons-only').checked});}catch(err){toast(err.message);}};$('#export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`kopit-${dateKey()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};}
function open(title,html,submit){
  const opener=document.activeElement?.id;
  modal.addEventListener('close',()=>{if(!modal.open&&opener)document.getElementById(opener)?.focus({preventScroll:true});},{once:true});
  $('#modal-title').textContent=title;
  const error=$('#modal-error');error.textContent='';
  modal.append(error);
  $('#modal-body').innerHTML=`<form id="modal-form" novalidate>${html}<div id="modal-feedback"></div><div class="form-actions"><button type="button" id="cancel">Отмена</button><button type="submit" class="primary" id="submit-modal">Сохранить</button></div></form>`;
  $('#modal-feedback').append(error);
  const form=$('#modal-form'),button=$('#submit-modal');
  form.setAttribute('aria-describedby','modal-error');
  form.querySelectorAll('input:not([type=hidden]),select,textarea').forEach(field=>field.setAttribute('aria-describedby',[field.getAttribute('aria-describedby'),'modal-error'].filter(Boolean).join(' ')));
  $('#cancel').onclick=()=>modal.close();
  form.addEventListener('click',e=>{const group=e.target.closest('[data-icon-group]');if(group){form.querySelectorAll('[data-icon-panel]').forEach(el=>el.hidden=el.dataset.iconPanel!==group.dataset.iconGroup);form.querySelectorAll('[data-icon-group]').forEach(el=>el.setAttribute('aria-pressed',String(el===group)));return;}const picked=e.target.closest('[data-icon-choice]');if(!picked)return;$('#icon-choice').value=picked.dataset.iconChoice;form.querySelectorAll('[data-icon-choice]').forEach(b=>{const selected=b===picked;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});});
  form.addEventListener('input' ,e=>{error.textContent='';e.target.removeAttribute('aria-invalid');});
  form.onsubmit=async e=>{
    e.preventDefault();if(button.disabled)return;
    const invalid=[...form.querySelectorAll('input,select')].find(input=>!input.validity.valid);
    if(invalid){error.textContent=invalid.validity.valueMissing?'Заполните обязательное поле.':'Проверьте введённое значение: '+invalid.validationMessage;invalid.setAttribute('aria-invalid','true');invalid.focus();return;}
    const idleLabel=button.textContent;
    button.disabled=true;button.textContent='Сохраняем…';form.setAttribute('aria-busy','true');
    try{await submit();modal.close();toast('Сохранено');}
    catch(err){error.textContent=err.message;button.disabled=false;button.textContent=idleLabel;error.scrollIntoView({block:'nearest'});}
    finally{form.removeAttribute('aria-busy');}
  };
  modal.showModal();requestAnimationFrame(fitVisibleViewport);
}
function openPage(kind,title,html,submit){
 if(pageFlow?.kind===kind&&$('#page-form'))return;
 if(!modal.open){modal.append($('#modal-error'));$('#modal-body').replaceChildren();}
 const origin=pageFlow?.origin||page;pageFlow=null;page=kind;render();pageFlow={kind,origin};
 $('#content').innerHTML=`<section class="page-flow"><button type="button" class="quiet flow-back" id="flow-back">← Назад</button><h1 tabindex="-1">${esc(title)}</h1><form id="page-form" novalidate>${html}<p id="flow-error" role="alert"></p><div class="form-actions"><button type="button" id="flow-cancel">Отмена</button><button type="submit" id="flow-submit" class="primary">Сохранить</button></div></form></section>`;
 const selected=['home','goals','history'].includes(origin)?origin:'home';document.querySelectorAll('.bottom-nav [data-page]').forEach(b=>{const active=b.dataset.page===selected;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 const form=$('#page-form'),button=$('#flow-submit');let busy=false;
 const leave=()=>{if(busy)return;goPage(origin);};$('#flow-back').onclick=leave;$('#flow-cancel').onclick=leave;
 form.onsubmit=async e=>{e.preventDefault();if(busy||button.disabled)return;const invalid=[...form.querySelectorAll('input,select')].find(input=>!input.validity.valid);if(invalid){$('#flow-error').textContent='Проверьте заполнение поля.';invalid.focus();return;}busy=true;button.disabled=true;setFlowBusy(true);try{await submit();goPage(origin);toast('Сохранено');}catch(e){if(!$('#page-form'))return;$('#flow-error').textContent=e.message;busy=false;button.disabled=false;setFlowBusy(false);}};
 window.scrollTo(0,0);$('.page-flow h1').focus({preventScroll:true});
}
function setFlowBusy(busy){
 if(!pageFlow)return;
 if(busy){pageFlow.controls=[...document.querySelectorAll('#header-tools button,.bottom-nav button,#page-form button:not(#flow-submit):not(#daily-zero),#page-form select')].map(el=>({el,disabled:el.disabled}));pageFlow.fields=[...document.querySelectorAll('#page-form input')].map(el=>({el,readOnly:el.readOnly}));for(const x of pageFlow.controls)x.el.disabled=true;for(const x of pageFlow.fields)x.el.readOnly=true;}
 else{for(const x of pageFlow.controls||[])x.el.disabled=x.disabled;for(const x of pageFlow.fields||[])x.el.readOnly=x.readOnly;}
}
const amountField=(value='')=>`<label for="amount">Сумма, ₽</label><input id="amount" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" placeholder="0" value="${value}" required autofocus>`;
function income(){if(ensureMember()&&!pendingMonth())expenseSheet(true);}
function dateTiles(id){
 const input=document.getElementById(id);if(!input)return;
 const shell=document.createElement('div');shell.className='date-picker';input.before(shell);
 const strip=document.createElement('div');strip.className='date-strip';strip.setAttribute('aria-label','Быстрый выбор даты');shell.append(strip);
 const calendar=document.createElement('label');calendar.className='calendar-tile';calendar.innerHTML=pictogram('calendar')+'<span class="sr-only">Выбрать другую дату</span>';shell.append(calendar);calendar.append(input);input.setAttribute('aria-label','Выбрать другую дату');
 const caption=document.createElement('p');caption.className='muted date-caption';shell.after(caption);
 const draw=()=>{strip.replaceChildren();const end=input.max;let day=new Date(end+'T12:00:00');const dates=[];for(let i=0;i<(id==='expense-date'?31:14);i++){const key=day.toISOString().slice(0,10);if(key>=input.min)dates.unshift(key);day.setDate(day.getDate()-1);}if(input.value&&!dates.includes(input.value))dates.unshift(input.value);
 for(const key of dates){const d=new Date(key+'T12:00:00'),b=document.createElement('button');b.type='button';b.className='date-tile';b.setAttribute('aria-label',d.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}));b.setAttribute('aria-pressed',String(input.value===key));b.innerHTML=`<strong>${d.getDate()}</strong><span>${d.toLocaleDateString('ru-RU',{weekday:'short'})}</span>`;b.onclick=()=>{input.value=key;input.dispatchEvent(new Event('change',{bubbles:true}));};strip.append(b);}
 caption.textContent=input.value?new Date(input.value+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}):'Выберите дату';requestAnimationFrame(()=>{const active=strip.querySelector('[aria-pressed=true]');if(active)strip.scrollLeft+=active.getBoundingClientRect().left-strip.getBoundingClientRect().left-(strip.clientWidth-active.clientWidth)/2;});};input.addEventListener('change',draw);draw();
}
const categoryPalette=[['sage','Шалфей','#e3efcf','#315a36'],['mint','Мятный','#d9f3e8','#23624e'],['teal','Бирюзовый','#d8eef0','#24616a'],['sky','Голубой','#dfedfc','#315f91'],['lavender','Лавандовый','#ebe5fa','#65508e'],['pink','Розовый','#f9e0e9','#913f61'],['peach','Персиковый','#fae5d8','#8d4f2f'],['sand','Песочный','#f5edcf','#756023'],['coral','Коралловый','#f9dfda','#934a40'],['slate','Серый','#e5eaf0','#4d6075']];
const categoryColorKey=()=>`kopit-category-colors:${location.pathname}:${email}`;
function categoryColors(){try{const values=JSON.parse(localStorage.getItem(categoryColorKey())||'{}');return values&&typeof values==='object'&&!Array.isArray(values)?values:{};}catch{return {};}}
function categoryColor(c){const saved=c?.color||categoryColors()[c?.id];return categoryPalette.find(p=>p[0]===saved)||categoryPalette[0];}
function categoryColorStyle(c){const p=categoryColor(c);return `--category-bg:${p[2]};--category-ink:${p[3]}`;}
function colorPicker(c){const chosen=categoryColor(c)[0];return `<fieldset class="category-color-picker"><legend>Цвет категории</legend><input type="hidden" id="category-color" value="${chosen}"><div class="color-options">${categoryPalette.map(([id,name,bg,ink])=>`<button type="button" data-category-color="${id}" aria-label="${name}" aria-pressed="${id===chosen}" style="--category-bg:${bg};--category-ink:${ink}"><span aria-hidden="true">${pictogram('check')}</span></button>`).join('')}</div><p class="muted">Цвет категории синхронизируется между устройствами одного аккаунта.</p></fieldset>`;}
function bindColorPicker(){document.querySelectorAll('[data-category-color]').forEach(b=>b.onclick=()=>{$('#category-color').value=b.dataset.categoryColor;document.querySelectorAll('[data-category-color]').forEach(other=>other.setAttribute('aria-pressed',String(other===b)));});}
function categoryTiles(select){
 const strip=document.createElement('div');strip.className='category-strip';strip.setAttribute('aria-label','Выбор категории');select.after(strip);select.classList.add('native-choice');
 const draw=()=>{const scrollLeft=strip.scrollLeft;strip.replaceChildren();for(const option of select.options){if(!option.value)continue;const c=state.categories.find(c=>c.id===option.value);if(!c)continue;const b=document.createElement('button');b.type='button';b.className='category-tile';b.style.cssText=categoryColorStyle(c);b.setAttribute('aria-pressed',String(select.value===c.id));b.innerHTML=`<span class="category-circle">${pictogram(itemIcon(c))}<span class="category-selected" aria-hidden="true">${pictogram('check')}</span></span><span class="category-label">${esc(c.name)}</span>`;b.onclick=()=>{select.value=c.id;select.dispatchEvent(new Event('change',{bubbles:true}));};strip.append(b);}strip.scrollLeft=scrollLeft;};select.addEventListener('change',draw);draw();
}
function tagSettings(){
 $('#content').innerHTML='<button type="button" class="quiet" id="tags-back">← Настройки</button><h1>Теги расходов</h1><div id="settings-tag-editor"></div>';
 $('#tags-back').onclick=()=>goPage('settings');
 tagPicker($('#settings-tag-editor'),[],null,true);
}
function tagPicker(root,initial=[],categoryId=null,editorOnly=false){
 let selected=[...new Set(initial)],created=[];
 root.innerHTML='<p class="field-title">Теги <span class="muted">· необязательно</span></p><div class="tag-choices"></div><div class="tag-create"><input type="text" maxlength="60" placeholder="Новый тег" aria-label="Название нового тега"><button type="button">+ Добавить</button></div><p class="muted tag-hint" role="status"></p>';
 const key=`kopit-expense-tags:${location.pathname}:${email}`;
 let preferences={added:[],hidden:[]};
 const managed=categoryId!==null||editorOnly;
 if(managed){try{const saved=JSON.parse(localStorage.getItem(key));if(Array.isArray(saved?.added)&&Array.isArray(saved?.hidden))preferences=saved;}catch{}}
 const savePreferences=()=>{try{localStorage.setItem(key,JSON.stringify(preferences));}catch{toast('Настройки тегов не удалось сохранить на этом устройстве.');}};
 const frequency=new Map();
 if(categoryId)for(const transaction of state.transactions){
   if(transaction.kind!=='expense'||transaction.category!==categoryId)continue;
   for(const tag of new Set(transaction.tags||[]))frequency.set(tag,(frequency.get(tag)||0)+1);
 }
 const suggestions=()=>[...new Set([...state.categories.flatMap(c=>c.tags||[]),...frequency.keys(),...preferences.added,...created,...selected])]
   .filter(tag=>!preferences.hidden.includes(tag))
   .sort((a,b)=>(frequency.get(b)||0)-(frequency.get(a)||0));
 if(editorOnly){
   root.querySelector('.field-title').remove();
   root.querySelector('.tag-choices').hidden=true;
   root.insertAdjacentHTML('beforeend','<p class="muted">Удалённые теги останутся в истории. Изменения подсказок сохраняются на этом устройстве.</p><div class="expense-tag-list"></div>');
 }else if(categoryId)root.insertAdjacentHTML('beforeend','<details class="expense-tag-editor"><summary>Управлять тегами</summary><p class="muted">Удалённые теги останутся в истории.</p><div class="expense-tag-list"></div></details>');
 const drawEditor=()=>{
   const list=root.querySelector('.expense-tag-list');if(!list)return;
   list.replaceChildren();
   const tags=suggestions();
   if(!tags.length)list.textContent='Пока нет тегов.';
   for(const tag of tags){
     const row=document.createElement('div');row.className='row';
     const label=document.createElement('span');label.textContent=tag;
     const remove=document.createElement('button');remove.type='button';remove.textContent='Удалить';
     remove.setAttribute('aria-label',`Удалить тег ${tag}`);
     remove.onclick=()=>{
       preferences.hidden.push(tag);preferences.added=preferences.added.filter(value=>value!==tag);
       selected=selected.filter(value=>value!==tag);savePreferences();draw();
     };
     row.append(label,remove);list.append(row);
   }
 };
 const draw=()=>{const pool=suggestions();const list=root.querySelector('.tag-choices');list.replaceChildren();for(const tag of editorOnly?[]:pool){const b=document.createElement('button');b.type='button';b.className='tag';b.textContent=tag;b.setAttribute('aria-pressed',String(selected.includes(tag)));b.onclick=()=>{if(selected.includes(tag))selected=selected.filter(t=>t!==tag);else if(selected.length<10)selected.push(tag);else{root.querySelector('.tag-hint').textContent='Можно выбрать до 10 тегов.';return;}draw();};list.append(b);}root.querySelector('.tag-hint').textContent=editorOnly?'':selected.length?`Выбрано: ${selected.length} из 10`:'Теги сохранятся вместе с расходом и будут доступны снова.';drawEditor();};
 const input=root.querySelector('input');const add=()=>{const tag=input.value.trim();if(!tag)return;if(!editorOnly&&selected.length>=10&&!selected.includes(tag)){root.querySelector('.tag-hint').textContent='Можно выбрать до 10 тегов.';return;}created.push(tag);if(managed){preferences.hidden=preferences.hidden.filter(value=>value!==tag);if(!preferences.added.includes(tag))preferences.added.push(tag);savePreferences();}if(!editorOnly&&!selected.includes(tag))selected.push(tag);input.value='';draw();};root.querySelector('.tag-create button').onclick=add;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add();}};draw();return ()=>[...selected];
}
let expenseGesture;
app.addEventListener('touchstart',event=>{
 const touch=event.touches[0];
 expenseGesture=null;
 if(page!=='home'||event.touches.length!==1||touch.clientX<24||touch.clientX>Math.min(100,innerWidth*.28))return;
 if(event.target.closest('button,input,select,a,[role="button"]')||document.querySelector('dialog[open]'))return;
 expenseGesture={x:touch.clientX,y:touch.clientY};
},{passive:true});
app.addEventListener('touchmove',event=>{
 if(!expenseGesture)return;
 const touch=event.touches[0];
 if(event.touches.length!==1||Math.abs(touch.clientY-expenseGesture.y)>30)expenseGesture=null;
},{passive:true});
app.addEventListener('touchcancel',()=>{expenseGesture=null;},{passive:true});
app.addEventListener('touchend',event=>{
 const start=expenseGesture;expenseGesture=null;
 if(!start||page!=='home'||pendingMonth()||document.querySelector('dialog[open]'))return;
 const touch=event.changedTouches[0],dx=touch.clientX-start.x,dy=Math.abs(touch.clientY-start.y);
 if(dx>=72&&dy<30&&dx>dy*2.5)expense();
},{passive:true});

function popularExpenseCategories(day){
 const previous=new Date(day.slice(0,7)+'-01T12:00:00Z');
 previous.setUTCMonth(previous.getUTCMonth()-1);
 const month=previous.toISOString().slice(0,7);
 const counts=new Map();
 for(const entry of state.transactions){
   if(entry.kind==='expense'&&entry.date.startsWith(month))counts.set(entry.category,(counts.get(entry.category)||0)+1);
 }
 return state.categories.filter(c=>!c.archived).sort((a,b)=>(counts.get(b.id)||0)-(counts.get(a.id)||0));
}
function expenseSheet(isIncome=false){
 if ($('#expense-sheet')) return;
 const sheet=document.createElement('dialog');
 sheet.id='expense-sheet';
 sheet.dataset.entry=isIncome?'income':'expense';
 sheet.setAttribute('aria-labelledby','expense-step-title');
 const maxDate=serverDay||dateKey();
 sheet.innerHTML=`<form id="page-form" novalidate>
   <div class="expense-sheet-header"><h1 id="expense-step-title" tabindex="-1" autofocus></h1><small id="expense-step-count" class="sr-only"></small><button id="expense-close" type="button" class="quiet" aria-label="Закрыть">✕</button></div>
   <div class="expense-step-window">
     <section data-expense-step="0">
       ${isIncome?'':`<div class="expense-date-top"><label class="sr-only" for="expense-date">Дата расхода</label><input id="expense-date" type="date" min="${esc(state.month)}-01" max="${esc(maxDate)}" value="${esc(maxDate)}" required></div>`}
       <label class="sr-only" for="amount">Сумма, ₽</label>
       <input id="amount" type="text" inputmode="none" autocomplete="off" maxlength="32" placeholder="0">

       ${isIncome?'':`<div class="expense-category-heading"><label for="category">Категория</label><button type="button" class="quiet" id="expense-add-category" aria-label="Новая категория">+</button></div><select id="category" required></select>
`}
       <div class="expense-keypad">${['1','2','3','4','5','6','7','8','9',',','0','⌫'].map(key=>`<button type="button" data-expense-key="${key}" aria-label="${key==='⌫'?'Удалить цифру':key}">${key}</button>`).join('')}</div>
     </section>
     <section data-expense-step="1" hidden>
       <p id="expense-summary" class="muted"></p><div id="expense-tags"></div>
     </section>
   </div>
   <p id="flow-error" role="alert"></p>
   <div class="form-actions"><button type="button" id="expense-back" hidden>← Назад</button><button type="button" id="expense-next" hidden>Далее →</button><button type="submit" id="flow-submit" class="primary"></button></div>
 </form>`;
 const trigger=document.activeElement;
 document.body.append(sheet);
 const form=$('form',sheet), amount=$('#amount',sheet), category=$('#category',sheet);
 const date=$('#expense-date',sheet), submit=$('#flow-submit',sheet), back=$('#expense-back',sheet);
 const error=$('#flow-error',sheet), title=$('#expense-step-title',sheet), nextButton=$('#expense-next',sheet);
 const panels=[...sheet.querySelectorAll('[data-expense-step]')];
 let step=0,busy=false,readTags=()=>[],tagCategory=null;
 const showStep=(next,animate=true)=>{
   const direction=next>step?1:-1;
   const motion=animate&&next!==step&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
   panels.forEach(panel=>panel.getAnimations().forEach(animation=>animation.cancel()));
   step=next;panels.forEach((panel,i)=>{panel.hidden=i!==step;});
   // One visible panel: no cloned inputs or overlapping text during navigation.
   if(motion)panels[step].animate([
     {transform:`translateX(${direction*16}px)`,opacity:0},
     {transform:'translateX(0)',opacity:1}
   ],{duration:180,easing:'cubic-bezier(.23,1,.32,1)'});
   title.textContent=isIncome?'Записать доход':step===0?'Записать расход':'Добавить теги';
   $('#expense-step-count',sheet).textContent=isIncome?'':`Расход · ${step+1} из 2`;
   back.hidden=step===0;nextButton.hidden=isIncome||step!==0;
   submit.textContent=isIncome?'Записать доход':'Записать расход';
   error.textContent='';title.focus({preventScroll:true});
 };
 function loadCategories(selected){
   category.replaceChildren(...popularExpenseCategories(maxDate).map(c=>new Option(c.name,c.id)));
   if(selected)category.value=selected;
   category.dispatchEvent(new Event('change'));
 }
 if(!isIncome){
 loadCategories();categoryTiles(category);dateTiles('expense-date');
 $('#expense-add-category',sheet).onclick=()=>categoryForm(null,id=>{if(sheet.open)loadCategories(id);});
 category.addEventListener('change',()=>{if(category.value===tagCategory)return;readTags=()=>[];$('#expense-tags',sheet).replaceChildren();});
 }
 sheet.querySelectorAll('[data-expense-key]').forEach(button=>button.onclick=()=>{
   const key=button.dataset.expenseKey,value=amount.value;
   if(key==='⌫')amount.value=value.slice(0,-1);
   else if(key===','){if(!/[.,]/.test(value))amount.value=(value||'0')+',';}
   else if(value.length<12&&!/[.,]\d{2}$/.test(value))amount.value=value==='0'?key:value+key;
   error.textContent='';
 });
 back.onclick=()=>showStep(step-1);
 $('#expense-close',sheet).onclick=()=>{if(!busy)sheet.close();};
 sheet.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 sheet.addEventListener('close',()=>{sheet.remove();if(trigger?.isConnected)trigger.focus();});
 function readEntry(){
   const value=money(amount.value);
   if(value<=0)throw Error('Введите сумму больше нуля.');
   if(isIncome)return {amount:value};
   if(!category.value)throw Error('Выберите или добавьте категорию.');
   if(!date.validity.valid)throw Error('Выберите дату текущего месяца.');
   return {amount:value,category:category.value,date:date.value,tags:step===1?readTags():[]};
 }
 nextButton.onclick=()=>{
   try{
     const entry=readEntry(),tags=$('#expense-tags',sheet);
     if(!tags.hasChildNodes())readTags=tagPicker(tags,[],entry.category);
     tagCategory=entry.category;
     $('#expense-summary',sheet).textContent=`${rub(entry.amount)} · ${category.selectedOptions[0].textContent}`;
     showStep(1);
   }catch(err){error.textContent=err.message;}
 };
 form.onsubmit=async event=>{
   event.preventDefault();
   if(busy)return;
   try{
     const entry=readEntry();
     busy=true;
     const buttons=[...form.querySelectorAll('button:not(:disabled)')];
     buttons.forEach(button=>button.disabled=true);
     const idleLabel=submit.textContent;
     submit.textContent='Сохраняем…';
     try{
       await action(isIncome?'income':'expense',entry);
       sheet.close();toast(isIncome?'Доход записан':'Расход записан');
     }finally{
       busy=false;buttons.forEach(button=>button.disabled=false);
       submit.textContent=idleLabel;
     }
   }catch(err){error.textContent=err.message;}
 };
 sheet.showModal();showStep(0,false);
}
function expense(details=false,draft={}){
 if(!ensureMember())return;
 if(!details){if(!pendingMonth())expenseSheet();return;}
 if(!state.categories.some(c=>!c.archived)){categoryForm(null,id=>expense(details,{...draft,category:id}));return;}
 openPage('expense',details?'Заменить часть начальных расходов':'Записать расход',memberNote()+amountField(draft.amount||'')+`${details?`<p class="note">Запись заменит часть начальной суммы ${rub(state.opening?.month===state.month?state.opening.spent:0)} без повторного списания.</p>`:''}<label for="category">Категория</label><select id="category">${state.categories.filter(c=>!c.archived).map(c=>`<option value="${c.id}" ${draft.category===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select><button type="button" class="quiet" id="expense-add-category">+ Новая категория</button><label for="expense-date">Дата расхода</label><input id="expense-date" type="date" min="${state.month}-01" max="${dateKey()}" value="${esc(draft.date||dateKey())}" required><p class="muted">Доступны даты текущего месяца.</p><div id="expense-tags"></div>`,()=>{const entry={amount:money($('#amount').value),category:$('#category').value,tags:readTags()};return details?action('opening_details',{entries:[entry],date:$('#expense-date').value}):action('expense',{...entry,date:$('#expense-date').value});});
 const readTags=tagPicker($('#expense-tags'),Array.isArray(draft.tags)?draft.tags:[]);dateTiles('expense-date');categoryTiles($('#category'));
 $('#expense-add-category').onclick=()=>{const captured={amount:$('#amount').value,date:$('#expense-date').value,tags:readTags()},origin=pageFlow.origin;categoryForm(null,id=>{pageFlow=null;page=origin;expense(details,{...captured,category:id});});};
}
function categoryForm(c,after){let saved=false;open(c?'Изменить категорию':'Новая категория',`<label for="name">Название</label><input id="name" maxlength="60" value="${esc(c?.name||'')}" required>${iconPicker(c)}${colorPicker(c)}<details ${c?.limit!=null?'open':''}><summary>Лимит — необязательно</summary><label for="limit">Месячный лимит, ₽</label><input id="limit" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" value="${c?.limit!=null?c.limit/100:''}" placeholder="Без лимита"></details>`,async()=>{const name=$('#name').value.trim(),color=$('#category-color').value;if(state.categories.some(item=>item.id!==c?.id&&item.name.toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Категория с таким названием уже есть.');await action('category',{id:c?.id,name,icon:$('#icon-choice').value,color,limit:$('#limit').value===''?null:money($('#limit').value)});const id=c?.id||state.categories.at(-1).id;try{const colors=categoryColors();colors[id]=color;localStorage.setItem(categoryColorKey(),JSON.stringify(colors));}catch{toast('Цвет не удалось сохранить в браузере.');}saved=true;render();});bindColorPicker();if(after)modal.addEventListener('close',()=>{if(saved)after(state.categories.at(-1).id);},{once:true});}
function goalForm(g){
 open(g?'Изменить цель':'Новая цель',ownerField(g)+`<label for="name">Название</label><input id="name" maxlength="60" value="${esc(g?.name||'')}" required><label for="target">Нужно накопить, ₽</label><input id="target" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" value="${g?g.target/100:''}" required><label for="saved">Уже накоплено, ₽</label><input id="saved" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" value="${g?g.saved/100:0}" ${g&&!supported('goal_balance')?'readonly':''}><p class="muted">${g?'Изменение фактической суммы не списывает бюджет. Подтвердите его ниже; разница сохранится в журнале.':'Укажите отдельные накопления, которые уже есть. Они не списываются из месячного бюджета.'}</p>${supported("goal_metadata")?`<button type="button" id="add-goal-deadline" class="quiet" ${g?.deadline?'hidden':''}>Добавить срок</button><div id="goal-deadline-wrap" ${g?.deadline?'':'hidden'}><label for="goal-deadline">Накопить к</label><input id="goal-deadline" type="date" value="${esc(g?.deadline||'')}"><button type="button" id="clear-goal-deadline" class="quiet">Убрать срок</button></div>`:""}${g&&supported("goal_balance")?'<label><input id="confirm-goal-balance" type="checkbox"> Подтверждаю изменение фактических накоплений. Оно изменяет общий капитал и будет записано в журнал.</label>':""}<div id="goal-preview" class="goal-preview" aria-live="polite"></div>`,()=>{const q={id:g?.id,name:$('#name').value,icon:itemIcon(g),target:money($('#target').value)};if($('#goal-owner'))q.owner_id=$('#goal-owner').value||null;if(supported('goal_metadata'))q.deadline=$('#goal-deadline').value||null;if(g&&money($('#saved').value)!==g.saved){if(!$('#confirm-goal-balance')?.checked)throw Error('Подтвердите корректировку фактических накоплений.');return action('goal_update',{...q,saved:money($('#saved').value),confirmed:true});}if(!g)q.saved=money($('#saved').value);return action('goal',q);});
 $('#submit-modal').textContent=g?'Сохранить изменения':'Создать цель';if($('#add-goal-deadline'))$('#add-goal-deadline').onclick=()=>{$('#goal-deadline-wrap').hidden=false;$('#add-goal-deadline').hidden=true;$('#goal-deadline').focus();};if($('#clear-goal-deadline'))$('#clear-goal-deadline').onclick=()=>{$('#goal-deadline').value='';$('#goal-deadline-wrap').hidden=true;$('#add-goal-deadline').hidden=false;$('#add-goal-deadline').focus();};
 const preview=()=>{try{const target=money($('#target').value),saved=money($('#saved').value);if(!target)throw Error();$('#goal-preview').innerHTML=ring({target,saved})+`<span>${rub(saved)} из ${rub(target)}</span>`;}catch{$('#goal-preview').textContent='Введите суммы, чтобы увидеть прогресс';}};
 $('#target').addEventListener('input',preview);$('#saved').addEventListener('input',preview);preview();
}
function goalExpense(g){
  open('Расход из цели',`<p>${esc(g.name)} · доступно ${rub(g.saved)}</p><label for="amount">Сумма, ₽</label><input id="amount" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" placeholder="Например, 2 000,50" required autofocus>`,()=>{
    const value=money($('#amount').value);
    if(value<=0)throw Error('Сумма расхода должна быть больше нуля.');
    const available=state.goals.find(goal=>goal.id===g.id)?.saved||0;
    if(value>available)throw Error(`В этой цели доступно ${rub(available)}. Уменьшите сумму расхода.`);
    return action('goal_expense',{id:g.id,amount:value});
  });
}
function canAllocate(){return state.free>0&&state.reserve>=state.budget&&(state.salary_version===2||(state.reserve>=state.budget+Math.max(0,-state.balance)&&state.balance+monthSpent()>=state.budget));}
function allocate(){
 if(pageFlow?.kind==='allocation')return;
 if(!canAllocate()){toast('Сначала обеспечьте следующий месяц.');return;}
 const goals=[...state.goals.filter(g=>!g.completed&&goalVisible(g)).map(g=>({...g})),{id:'salary-reserve-ui',name:'Резерв будущих зарплат',reserve_target:true}],total=state.free;let saving=false;
 openPage('allocation','Распределить деньги',`<p class="muted">Доступно ${rub(total)}. Шаг ползунка — 500 ₽. Остаток меньше 500 ₽ отправим в резерв при сохранении.</p>${goals.map((g,i)=>`<div class="allocation-item"><label for="alloc-${i}">${esc(g.name)}</label><input id="alloc-${i}" class="allocation" data-index="${i}" aria-label="Сумма для ${esc(g.name)}" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" maxlength="32" value="0" required><input class="allocation-slider" data-index="${i}" type="range" min="0" max="${total}" step="50000" value="0" aria-label="Распределить в ${esc(g.name)}"></div>`).join('')}<div class="row"><span>Останется свободно</span><strong id="allocation-left">${rub(total)}</strong></div><p id="allocation-remainder" class="muted" role="status"></p>`,()=>{
  if(saving)return;const values=read();const allocations={};let reserve_amount=0;goals.forEach((g,i)=>{if(g.reserve_target)reserve_amount=values[i];else allocations[g.id]=values[i];});const left=total-values.reduce((a,v)=>a+v,0);if(left>0&&left<50000)reserve_amount+=left;saving=true;inputs.forEach(i=>i.readOnly=true);sliders.forEach(i=>i.disabled=true);return action('allocate',{allocations,reserve_amount}).catch(e=>{saving=false;inputs.forEach(i=>i.readOnly=false);sliders.forEach(i=>i.disabled=false);throw e;});
 });
 const root=$('#page-form')||modal,saveButton=$('#flow-submit')||$('#submit-modal'),errorNode=$('#flow-error')||$('#modal-error');
 const inputs=[...root.querySelectorAll('.allocation')],sliders=[...root.querySelectorAll('.allocation-slider')];
 function read(){const values=inputs.map(i=>money(i.value)),used=values.reduce((a,v)=>a+v,0);if(!Number.isSafeInteger(used)||used>total)throw Error('Сумма превышает доступные деньги. Уменьшите распределение.');return values;}
 function update(){if(saving)return;try{
  const values=read(),used=values.reduce((a,v)=>a+v,0),left=total-used,automatic=left>0&&left<50000?left:0;
  $('#allocation-left').textContent=rub(left-automatic);$('#allocation-remainder').textContent=automatic?`${rub(automatic)} дополнительно в резерв будущих зарплат`:'';
  sliders.forEach((slider,i)=>{const available=total-used+values[i];slider.max=Math.floor(available/50000)*50000;slider.value=Math.floor(values[i]/50000)*50000;slider.disabled=Number(slider.max)===0;});
  errorNode.textContent='';saveButton.disabled=false;
 }catch(e){errorNode.textContent=e.message;saveButton.disabled=true;sliders.forEach(slider=>slider.disabled=true);}}
 inputs.forEach(input=>input.oninput=update);
 sliders.forEach((slider,i)=>slider.oninput=()=>{
  if(saving)return;
  try{const values=read(),available=total-values.reduce((sum,v,j)=>sum+(j===i?0:v),0),maximum=Math.floor(available/50000)*50000;const value=Math.max(0,Math.min(maximum,Math.floor(Number(slider.value)/50000)*50000));inputs[i].value=value/100;update();}catch{update();}
 });update();
}
function dailyFlow(){
 if(!ensureMember())return;
 if(pageFlow?.kind==='daily')return;
 if(pendingMonth()){toast('Сначала завершите предыдущий месяц.');return;}
 const categories=state.categories.filter(c=>!c.archived);
 if(!categories.length){categoryForm(null,()=>dailyFlow());return;}
 openPage('daily','Как прошёл день?',memberNote()+`<p class="muted">Добавьте расходы, которые ещё не записаны. Уже сохранённые суммы повторно вводить не нужно.</p><label for="daily-date">Дата</label><input id="daily-date" type="date" min="${state.month}-01" max="${dateKey()}" value="${dateKey()}" required><p class="muted" id="daily-recorded"></p><div id="daily-entries"></div><button type="button" id="daily-add" class="secondary">+ Добавить расход</button><div class="row"><span>Новые расходы</span><strong id="daily-total">0 ₽</strong></div><button type="button" class="quiet" id="daily-zero">Сегодня без расходов</button>`,()=>{const entries=readDaily();if(!entries.length)throw Error('Введите сумму хотя бы для одной категории или отметьте день без расходов.');return action('daily_expenses',{date:$('#daily-date').value,entries});});
 dateTiles('daily-date');
 $('#flow-submit').textContent='Сохранить расходы';
 function readDaily(){return [...$('#daily-entries').children].map(row=>({category:$('select',row).value,amount:$('input',row).value.trim()?money($('input',row).value):0,tags:row.readTags?row.readTags():[]})).filter(e=>e.amount>0).map(e=>{if(!e.category)throw Error('Выберите категорию для каждого расхода.');return e;});}
 const update=()=>{const date=$('#daily-date').value,records=state.transactions.filter(t=>t.kind==='expense'&&t.date===date),spent=records.reduce((a,t)=>a+t.amount,0);$('#daily-recorded').textContent='Уже записано за день: '+rub(spent);$('#daily-zero').hidden=spent>0;$('#daily-zero').textContent=date===dateKey()?'Сегодня без расходов':'День без расходов';for(const row of $('#daily-entries').children){const used=records.filter(t=>t.category===$('select',row).value).reduce((a,t)=>a+t.amount,0);$('.daily-existing',row).textContent=used?'Уже записано '+rub(used):'';}try{$('#daily-total').textContent=rub(readDaily().reduce((a,e)=>a+e.amount,0));$('#flow-error').textContent='';}catch(e){$('#daily-total').textContent='Проверьте суммы';$('#flow-error').textContent=e.message;}};
 let entryIndex=0;
 $('#daily-add').onclick=()=>{const i=entryIndex++,row=document.createElement('div');row.className='daily-amount-row';row.innerHTML=`<div><label for="daily-category-${i}">Категория</label><select id="daily-category-${i}" required><option value="">Выберите категорию</option>${categories.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><small class="daily-existing"></small></div><div><label for="daily-amount-${i}">Сумма, ₽</label><input id="daily-amount-${i}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="32" autocomplete="off" placeholder="0" required></div><button type="button" class="quiet daily-remove" aria-label="Убрать расход">Убрать</button>`;row.querySelector('button').onclick=()=>{row.remove();update();};$('#daily-entries').append(row);categoryTiles($('select',row));const tags=document.createElement('details');tags.className='daily-tags';tags.innerHTML='<summary>Теги — по желанию</summary><div></div>';row.append(tags);row.readTags=tagPicker(tags.querySelector('div'));update();};
 $('#daily-date').onchange=update;$('#daily-entries').addEventListener('input',update);$('#daily-entries').addEventListener('change',update);
 $('#daily-zero').onclick=async()=>{let entries;try{entries=readDaily();}catch(e){$('#flow-error').textContent=e.message;return;}if(entries.length){$('#flow-error').textContent='Сначала очистите новые расходы, чтобы отметить день без расходов.';return;}const b=$('#daily-zero');if(b.disabled)return;const origin=pageFlow.origin;b.disabled=true;$('#flow-submit').disabled=true;setFlowBusy(true);try{await action('daily_expenses',{date:$('#daily-date').value,entries:[]});goPage(origin);toast('День отмечен без расходов');}catch(e){if(!$('#page-form'))return;$('#flow-error').textContent=e.message;b.disabled=false;$('#flow-submit').disabled=false;setFlowBusy(false);}};update();
}

const pushStorageKey=()=>`kopit-push:${location.pathname}:${email}`;
function pushLocal(suffix,value){try{const key=pushStorageKey()+':'+suffix;if(value===undefined)return localStorage.getItem(key);value===null?localStorage.removeItem(key):localStorage.setItem(key,value);}catch{}return null;}
function pushSupported(){return window.isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;}
async function pushRegistration(){return navigator.serviceWorker.getRegistration(new URL('./',location.href).href);}
async function enablePush(){
 if(!pushSupported())throw Error('В этом браузере push недоступен. На iPhone добавьте Копит на экран «Домой» и откройте оттуда.');
 // Call permission synchronously from the user's click, before network requests.
 const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
 if(permission!=='granted')throw Error(permission==='denied'?'Уведомления запрещены в настройках браузера. Разрешите их для этого сайта.':'Разрешение не получено. Можно включить уведомления позже.');
 const configuration=await api('push_key',{});
 if(!configuration?.available||!configuration.public_key)throw Error('Сервер уведомлений ещё не подключён. Попробуйте позже.');
 await navigator.serviceWorker.register('./notification-worker.js',{scope:'./'});
 const registration=await navigator.serviceWorker.ready;
 const bytes=Uint8Array.from(atob(configuration.public_key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
 await api('push_subscribe',{subscription:subscription.toJSON()});
 const daily=$('#notify-time')?.value||state.reminders.daily||'21:00';
 await action('reminders',{enabled:true,daily,day:1});
 pushLocal('enabled','1');pushLocal('dismissed',null);goPage('notifications');toast('Уведомления включены на этом устройстве');
}
async function disablePush(){
 const registration=await pushRegistration(),subscription=await registration?.pushManager.getSubscription();
 if(subscription){await api('push_unsubscribe',{endpoint:subscription.endpoint});await subscription.unsubscribe();}
 pushLocal('enabled',null);goPage('notifications');toast('Уведомления на этом устройстве отключены');
}
function notificationSettings(){
 const supported=pushSupported(),enabled=pushLocal('enabled')==='1'&&supported&&Notification.permission==='granted';
 $('#content').innerHTML=`<h1>Уведомления</h1><p class="muted">Напоминания приходят и при закрытом Копит. Интернет и разрешение браузера необходимы; время — московское.</p><section class="card"><h2>Как прошёл день?</h2><p>Вечером предложим записать расходы и проверить, на что вы потратили сегодня. Нажатие откроет дневник.</p><label for="notify-time">Время итогов дня</label><input id="notify-time" type="time" required value="${esc(state.reminders.daily||'21:00')}"></section><section class="card"><h2>Начало месяца</h2><p>Первого числа в 09:00 напомним завершить предыдущий месяц и распределить свободные деньги по целям или в резерв. Остатки меняются только после вашего подтверждения в приложении.</p></section><p class="note">На iPhone: Safari → Поделиться → На экран «Домой». Откройте Копит с появившейся иконки и нажмите «Включить».</p><p id="push-status" role="status">${enabled?'Включены на этом устройстве':supported?'На этом устройстве пока не включены':'В этом браузере push недоступен. Используйте поддерживаемый браузер или приложение с экрана «Домой».'}</p><p id="push-error" role="alert"></p><div class="notification-actions"><button id="push-enable" class="primary" ${enabled||!supported?'hidden':''}>Включить уведомления</button><button id="push-save" class="primary" ${enabled?'':'hidden'}>Сохранить время</button><button id="push-disable" ${enabled?'':'hidden'}>Отключить на этом устройстве</button></div><p class="muted">Суммы и категории не показываются на экране блокировки. Отправляем напоминание, а подробности открываются внутри аккаунта.</p>`;
 const run=fn=>async()=>{const time=$('#notify-time');if(!time.reportValidity())return;const buttons=[...document.querySelectorAll('.notification-actions button')];buttons.forEach(b=>b.disabled=true);try{await fn();}catch(e){if($('#push-error'))$('#push-error').textContent=e.message;buttons.forEach(b=>b.disabled=false);}};
 $('#push-enable').onclick=run(enablePush);$('#push-disable').onclick=run(disablePush);
 $('#push-save').onclick=run(async()=>{const daily=$('#notify-time').value;await action('reminders',{enabled:true,daily,day:1});toast('Время уведомлений сохранено');});
}
let reminderIntent=new URLSearchParams(location.search).get('reminder');
if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('message',event=>{if(event.data?.type==='kopit-reminder'&&['daily','monthly'].includes(event.data.kind)){reminderIntent=event.data.kind;remind();}});
function remind(){
 if(!state||needsSetup())return;
 if(reminderIntent){const kind=reminderIntent;reminderIntent=null;const url=new URL(location.href);url.searchParams.delete('reminder');window.history.replaceState(null,'',url);if(pageFlow||modal.open){toast('Завершите открытую форму. Затем откройте дневник или цели.');return;}if(kind==='monthly'||pendingMonth()){goPage(pendingMonth()?'closing':'goals');return;}if(kind==='daily'){dailyFlow();return;}}
 if(page==='home'&&!pageFlow&&!$('#notification-invite')&&!pushLocal('dismissed')&&pushLocal('enabled')!=='1'){
  $('#content')?.insertAdjacentHTML('beforeend','<section id="notification-invite" class="note"><h2>Напомнить об итогах дня?</h2><p>Вечером — расходы за день. Первого числа — завершение месяца и распределение денег.</p><div class="actions"><button id="notification-open">Настроить уведомления</button><button id="notification-later" class="quiet">Позже</button></div></section>');
  $('#notification-open').onclick=()=>goPage('notifications');$('#notification-later').onclick=()=>{pushLocal('dismissed','1');$('#notification-invite').remove();};
 }
}

modal.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const elements=[...modal.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')].filter(el=>!el.disabled&&el.tabIndex>=0&&el.getClientRects().length);const first=elements[0],last=elements.at(-1);if(!first)return;if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}});
$('#close-modal').onclick=()=>modal.close();$('#logout').onclick=async()=>{try{await api('logout',{});auth();}catch(e){toast(e.message);}};
setInterval(async()=>{if(!window.KOPIT_DEMO&&state&&!needsSetup()&&!modal.open&&!$('input:focus')&&!$('select:focus')){try{const next=await api('state');if(next.revision!==revision||(next.server_date&&next.server_date!==serverDay)||renderedDay!==dateKey()){accept(next);render();}}catch{}}remind();},15000);
// One question per screen; the complete draft is committed in a single action.
let setupDraft=null,setupStage='welcome',setupBack=[],setupSaving=false;
function needsSetup(){return state&&state.onboarding_complete!==true&&!state.transactions.length&&!state.categories.length&&!state.balance&&!state.reserve&&!state.free&&!state.goals.some(g=>g.saved||!g.reserve);}
function startSetup(){
 setupDraft={budget:17500000,total:0,balance:0,spent:0,reserve:0,goals:[],categories:[],goalName:'',goalTarget:0,goalSaved:0,categoryName:'',categoryLimit:null};setupStage='budget';setupBack=[];drawSetup();
}
function drawSetup(){
 const d=setupDraft,stage=setupStage;
 const next=(target)=>{setupBack.push(stage);setupStage=target;drawSetup();window.scrollTo(0,0);};
 const field=(label,value,placeholder='0')=>`<label for="setup-value">${label}</label><input id="setup-value" type="text" inputmode="decimal" autocomplete="off" value="${value===null?'':esc(value/100)}" placeholder="${placeholder}">`;
 const nameField=(label,value)=>`<label for="setup-name">${label}</label><input id="setup-name" type="text" maxlength="60" autocomplete="off" value="${esc(value)}" required>`;
 let heading='',copy='',body='',button='Далее',extra='';
 const sections={welcome:1,budget:1,total:2,balance:2,spent:2,reserve:2,goals:3,goalName:3,goalTarget:3,goalSaved:3,categories:4,categoryName:4,categoryLimit:4,review:5};
 if(stage==='welcome'){heading='Настроим ваш бюджет';copy='Ответьте на несколько вопросов: сколько вы планируете тратить, какие суммы уже есть, на что копите и куда обычно тратите. На каждом экране — один шаг.';body='<p>Введённые данные сохранятся после проверки в конце. Если закрыть страницу раньше, настройку нужно будет начать заново.</p>';button='Начать';}
 if(stage==='budget'){heading='Какая планируемая сумма трат за месяц?';copy='Это ваша зарплата самому себе. План не создаёт деньги: дальше подтвердим фактические начальные остатки.';body=field('Зарплата на месяц, ₽',d.budget)+`<p id="salary-preview">Зарплата на месяц — ${rub(d.budget)}</p>`;}
 if(stage==='total'){heading='Сколько денег у вас сейчас есть?';copy='Подтвердите фактическую сумму, которая уже есть. Зарплата текущего месяца предполагается выделенной, но если денег меньше — укажите реальную сумму. Укажите общую доступную сумму на текущий месяц, резерв и будущие распределения. Деньги, уже отложенные на конкретные цели, сюда не включайте: их укажем отдельно.';body=field('Доступные деньги, ₽',d.total);}
 if(stage==='balance'){heading='Сколько оставите на остаток месяца?';copy=`Это сумма для расходов с сегодняшнего дня до конца месяца. Доступно ${rub(d.total)}, месячный бюджет ${rub(d.budget)}.`;body=field('Остаток на месяц, ₽',d.balance);}
 if(stage==='spent'){heading='Сколько уже потратили в этом месяце?';copy='Необязательно. Можно пропустить и заполнить позже в настройках. Подробные записи смогут заменить эту сумму без двойного учёта.';body=field('Уже потрачено, ₽',d.spent);extra='<button type="button" id="skip-spent">Пропустить</button>';}
 if(stage==='reserve'){heading='Сколько отложите на следующий месяц?';copy=`После текущего остатка осталось ${rub(d.total-d.balance)}. Резерв может содержать несколько зарплат. Укажите деньги, которые уже есть; не включайте накопления целей повторно.`;body=field('Резерв будущих зарплат, ₽',d.reserve);}
 if(stage==='goals'){heading='На что ещё хотите накопить?';copy='Добавьте свои цели по одной. Для каждой укажем нужную сумму и то, что уже накоплено. Можно продолжить без дополнительных целей.';body=`<div class="setup-list">${d.goals.map((g,i)=>`<div class="row"><div><strong>${esc(g.name)}</strong><small>${rub(g.saved)} из ${rub(g.target)}${g.completed?" · Завершена":""}</small></div><button type="button" class="quiet" data-remove-goal="${i}" aria-label="Удалить цель ${esc(g.name)}">Убрать</button></div>`).join('')}</div>`;extra='<button type="button" id="setup-add-goal">+ Добавить цель</button>';}
 if(stage==='goalName'){heading='Как называется цель?';copy='Например, отпуск или новый ноутбук.';body=nameField('Название цели',d.goalName);}
 if(stage==='goalTarget'){heading='Сколько нужно накопить?';copy=`Цель: ${d.goalName}.`;body=field('Сумма цели, ₽',d.goalTarget);}
 if(stage==='goalSaved'){heading='Сколько уже накоплено на эту цель?';copy=`Цель: ${d.goalName}. Эти накопления должны быть отдельными от общей доступной суммы, указанной раньше.`;body=field('Уже накоплено, ₽',d.goalSaved);button='Добавить цель';}
 if(stage==='categories'){heading='На что обычно тратите?';copy='Добавьте основные категории по одной. Можно продолжить без категорий и создать их позже.';body=`<div class="setup-list">${d.categories.map((c,i)=>`<div class="row"><div><strong>${esc(c.name)}</strong><small>${c.limit===null?'Без лимита':'Лимит '+rub(c.limit)}</small></div><button type="button" class="quiet" data-remove-category="${i}" aria-label="Удалить категорию ${esc(c.name)}">Убрать</button></div>`).join('')||'<p class="muted">Пока нет категорий.</p>'}</div>`;extra='<button type="button" id="setup-add-category">+ Добавить категорию</button>';}
 if(stage==='categoryName'){heading='Как назвать категорию?';copy='Например, еда, жильё или машина.';body=nameField('Название категории',d.categoryName);}
 if(stage==='categoryLimit'){heading='Нужен лимит для этой категории?';copy=`Категория: ${d.categoryName}. Сумма всех лимитов не должна превышать ${rub(d.budget)}. Можно оставить поле пустым.`;body=field('Месячный лимит, ₽ — необязательно',d.categoryLimit,'Без лимита');button='Добавить категорию';}
 if(stage==='review'){
  heading='Проверьте начальные данные';copy='Это стартовые остатки, а не новые поступления или расходы. После сохранения можно записывать обычные операции.';button='Сохранить и начать';
  body=`<dl class="setup-summary"><dt>Бюджет месяца</dt><dd>${rub(d.budget)}</dd><dt>Осталось на месяц</dt><dd>${rub(d.balance)}</dd><dt>Уже потрачено</dt><dd>${rub(d.spent)}</dd><dt>Резерв будущих зарплат</dt><dd>${rub(d.reserve)}</dd><dt>Для распределения по целям</dt><dd>${rub(d.total-d.balance-d.reserve)}</dd><dt>Уже накоплено в целях</dt><dd>${rub(d.goals.reduce((s,g)=>s+g.saved,0))}</dd><dt>Всего денег с накоплениями</dt><dd>${rub(d.total+d.goals.reduce((s,g)=>s+g.saved,0))}</dd></dl><p><strong>Цели:</strong> ${d.goals.map(g=>esc(g.name)).join(', ')||'пока не добавлены'}.</p><p><strong>Категории:</strong> ${d.categories.map(c=>esc(c.name)+(c.limit===null?' (без лимита)':' ('+rub(c.limit)+')')).join(', ')||'пока не добавлены'}.</p>${d.reserve<d.budget||d.balance+d.spent<d.budget?'<div class="note">Распределение новых денег по целям станет доступно, когда обеспечены бюджет текущего месяца и резерв на следующий.</div>':''}`;
 }
 app.innerHTML=`<section class="setup" aria-label="Первоначальная настройка"><div class="eyebrow">Начало работы · ${sections[stage]} / 5</div><progress class="setup-progress" max="5" value="${sections[stage]}" aria-label="Этап ${sections[stage]} из 5"></progress><h1 tabindex="-1">${esc(heading)}</h1><p class="setup-copy">${esc(copy)}</p><form id="setup-form" novalidate>${body}<p id="setup-error" role="alert"></p><div class="setup-actions">${extra}<button type="submit" class="primary" id="setup-next">${button}</button>${setupBack.length?'<button type="button" class="quiet" id="setup-back">Назад</button>':''}</div></form><p class="muted setup-save-note">Сохраним все ответы после кнопки «Сохранить и начать».</p></section>`;
 if($('#salary-preview'))$('#setup-value').oninput=()=>{try{$('#salary-preview').textContent='Зарплата на месяц — '+rub(money($('#setup-value').value));}catch{$('#salary-preview').textContent='Введите плановую сумму';}};
 if($('#skip-spent'))$('#skip-spent').onclick=()=>{d.spent=0;d.total=d.budget;next('total');};
 $('h1',app).focus({preventScroll:true});
 if($('#setup-back'))$('#setup-back').onclick=()=>{if(setupSaving)return;setupStage=setupBack.pop();drawSetup();};
 if($('#setup-add-goal'))$('#setup-add-goal').onclick=()=>{d.goalName='';d.goalTarget=0;d.goalSaved=0;next('goalName');};
 if($('#setup-add-category'))$('#setup-add-category').onclick=()=>{d.categoryName='';d.categoryLimit=null;next('categoryName');};
 for(const type of ['goal','category'])app.querySelectorAll(`[data-remove-${type}]`).forEach(b=>b.onclick=()=>{d[type==='goal'?'goals':'categories'].splice(Number(b.dataset[type==='goal'?'removeGoal':'removeCategory']),1);drawSetup();});
 $('#setup-form').onsubmit=async e=>{
  e.preventDefault();if(setupSaving)return;
  try{
   const value=()=>{const n=money($('#setup-value').value);if(n>100000000000)throw Error('Укажите сумму не больше 1 000 000 000 ₽.');return n;};
   const name=()=>{const n=$('#setup-name').value.trim();if(!n||n.length>60)throw Error('Введите название от 1 до 60 символов.');return n;};
   if(stage==='welcome')return next('budget');
   if(stage==='budget'){const n=value();if(!n)throw Error('Бюджет должен быть больше нуля.');d.budget=n;return next('spent');}
   if(stage==='total'){d.total=value();d.balance=Math.min(d.total,Math.max(0,d.budget-d.spent));return next('balance');}
   if(stage==='balance'){const n=value();if(n>d.total||n>d.budget)throw Error('Остаток не должен превышать доступные деньги или бюджет месяца.');d.balance=n;d.reserve=Math.max(0,d.total-d.balance);return next('reserve');}
   if(stage==='spent'){const n=value();d.spent=n;d.total=Math.max(0,d.budget-n);return next('total');}
   if(stage==='reserve'){const n=value();if(n>d.total-d.balance)throw Error('Резерв превышает фактическую доступную сумму.');d.reserve=n;return next('goals');}
   if(stage==='goals')return next('categories');
   if(stage==='goalName'){d.goalName=name();return next('goalTarget');}
   if(stage==='goalTarget'){const n=value();if(!n)throw Error('Сумма цели должна быть больше нуля.');d.goalTarget=n;return next('goalSaved');}
   if(stage==='goalSaved'){d.goalSaved=value();if(d.goals.length>=99)throw Error('Можно добавить не больше 99 дополнительных целей.');d.goals.push({name:d.goalName,target:d.goalTarget,saved:d.goalSaved,reserve:false,icon:itemIcon({name:d.goalName})});setupBack=setupBack.slice(0,setupBack.lastIndexOf('goals'));setupStage='goals';return drawSetup();}
   if(stage==='categories')return next('review');
   if(stage==='categoryName'){d.categoryName=name();return next('categoryLimit');}
   if(stage==='categoryLimit'){const raw=$('#setup-value').value.trim(),limit=raw===''?null:value();if(d.categories.reduce((s,c)=>s+(c.limit||0),0)+(limit||0)>d.budget)throw Error('Сумма лимитов категорий превышает бюджет месяца.');if(d.categories.length>=100)throw Error('Можно добавить не больше 100 категорий.');d.categories.push({name:d.categoryName,limit,icon:itemIcon({name:d.categoryName})});setupBack=setupBack.slice(0,setupBack.lastIndexOf('categories'));setupStage='categories';return drawSetup();}
   if(stage==='review'){
    setupSaving=true;app.querySelectorAll('button').forEach(b=>b.disabled=true);
    await action('salary_onboarding',{budget:d.budget,total:d.total,balance:d.balance,spent:d.spent,reserve:d.reserve,goals:d.goals,categories:d.categories});
    setupDraft=null;toast('Настройка сохранена. Можно записывать доходы и расходы.');
   }
  }catch(err){if(!needsSetup()){setupDraft=null;render();toast(err.message);return;}if($('#setup-error'))$('#setup-error').textContent=err.message;else toast(err.message);app.querySelectorAll('button').forEach(b=>b.disabled=false);}finally{setupSaving=false;}
 };
}

function fitVisibleViewport(){
 const v=window.visualViewport,height=v?.height||window.innerHeight,top=v?.offsetTop||0;
 document.documentElement.style.setProperty('--keyboard-gap',Math.max(0,window.innerHeight-height)+'px');document.documentElement.style.setProperty('--visual-height',height+'px');document.documentElement.style.setProperty('--visual-top',top+'px');
 const editing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'');document.body.classList.toggle('keyboard-open',editing&&height<window.innerHeight-120);
 if(modal.open){modal.style.top=Math.max(top+8,top+height-modal.getBoundingClientRect().height-8)+'px';}
 const field=document.activeElement;if(!editing||field.type==='range'||field.type==='checkbox')return;
 const r=field.getBoundingClientRect(),header=document.querySelector('.header').getBoundingClientRect(),lower=top+height-20,upper=modal.open?Math.max(top+64,$('.modal-head').getBoundingClientRect().bottom+8):Math.max(top+16,header.bottom+12);let delta=0;if(r.bottom>lower)delta=r.bottom-lower;else if(r.top<upper)delta=r.top-upper;if(delta){const dialog=field.closest('dialog[open]');if(dialog)dialog.scrollTop+=delta;else window.scrollBy(0,delta);}
}
if(window.visualViewport){for(const event of ['resize','scroll'])window.visualViewport.addEventListener(event,()=>requestAnimationFrame(fitVisibleViewport));}
window.addEventListener('resize',()=>requestAnimationFrame(fitVisibleViewport));document.addEventListener('focusin',()=>requestAnimationFrame(fitVisibleViewport));document.addEventListener('focusout',()=>requestAnimationFrame(fitVisibleViewport));modal.addEventListener('close',()=>{modal.style.top='';document.body.classList.remove('keyboard-open');});fitVisibleViewport();
load();

function confirmDeleteTransaction(t){
 if(!t.date.startsWith(state.month)||pendingMonth()){toast('Закрытые месяцы доступны только для просмотра.');return;}
 open(t.kind==='expense'?'Удалить расход?':'Удалить доход?',
   `<p><strong>${esc(rub(t.amount))}</strong> · ${esc(t.category_name||'Доход')}</p><p>${esc(new Date(t.date+'T12:00:00').toLocaleDateString('ru-RU'))}</p><p>Запись будет удалена, а остатки пересчитаны. Удаление можно отменить в истории до завершения месяца.</p>`,
   ()=>action('transaction_delete',{id:t.id}));
 $('#submit-modal').textContent='Удалить';
 $('#cancel').focus({preventScroll:true});
}
function editTransaction(t){
 if(!t.date.startsWith(state.month)||pendingMonth()){open('Запись истории','<p>Закрытые месяцы доступны только для просмотра.</p>',async()=>{});return;}
 if(t.kind==='income'&&!t.funding){open('Доход до обновления','<p>Для исправления этого дохода нужна отдельная сверка его распределения. Накопления остаются сохранными.</p>',async()=>{});return;}
 open('Изменить '+(t.kind==='income'?'доход':'расход'),amountField(t.amount/100)+`<label for="edit-date">Дата</label><input id="edit-date" type="date" min="${state.month}-01" max="${serverDay||dateKey()}" value="${t.date}" required>${t.kind==='expense'?`<label for="edit-category">Категория</label><select id="edit-category">${state.categories.filter(c=>!c.archived||c.id===t.category).map(c=>`<option value="${esc(c.id)}" ${c.id===t.category?'selected':''}>${esc(c.name)}</option>`).join('')}</select><div id="edit-tags"></div>`:''}<button type="button" id="delete-transaction" class="quiet">Удалить запись</button><p class="muted">Удаление можно отменить в истории до завершения месяца.</p>`,()=>action('transaction_edit',{id:t.id,amount:money($('#amount').value),date:$('#edit-date').value,...(t.kind==='expense'?{category:$('#edit-category').value,tags:readEditTags()}: {})}));
 dateTiles('edit-date');let readEditTags=()=>[];if(t.kind==='expense'){categoryTiles($('#edit-category'));readEditTags=tagPicker($('#edit-tags'),t.tags||[]);}
 $('#delete-transaction').onclick=()=>confirmDeleteTransaction(t);
}
function monthClosing(){
 if(!pendingMonth()){goPage('home');return;}
 const q=closingPreview||KopitDesignRules.preview(state);
 $('#content').innerHTML=`<button class="quiet" id="closing-back">← Обзор</button><h1>Завершить месяц</h1><p>${esc(new Date(q.from_month+'-01T12:00:00').toLocaleDateString('ru',{month:'long',year:'numeric'}))} → ${esc(new Date(q.to_month+'-01T12:00:00').toLocaleDateString('ru',{month:'long',year:'numeric'}))}</p><div class="row"><span>${q.carry<0?'Перерасход прошлого месяца':'Остаток прошлого месяца'}</span><strong>${rub(q.carry)}</strong></div><div class="row"><span>Возьмём из резерва</span><strong>${rub(q.reserve_transfer)}</strong></div><div class="row"><span>Доступно в новом месяце</span><strong>${rub(q.next_balance)}</strong></div><p class="muted">${q.carry<0?`Перерасход ${rub(-q.carry)} уменьшает доступные деньги нового месяца. Из резерва перенесём не больше месячного бюджета.`:`Остаток перенесём, из резерва добавим недостающее до бюджета месяца.`} Бюджет месяца — ${rub(state.budget)}.</p>${q.income<state.budget?`<p class="note">За месяц заработано ${rub(q.income)} — меньше бюджета ${rub(state.budget)}.${q.shortfall?'':' Прежние остатки покрывают новый месяц.'}</p>`:''}${q.shortfall?`<p class="note" role="status">Доступно меньше плана на ${rub(q.shortfall)}. Перенесём все доступные деньги. Следующие поступления пополнят резерв следующего месяца.</p>`:''}${state.free?`<section class="closing-distribution" aria-label="Распределение перед завершением"><p>Перед завершением распределите ${rub(state.free)}.</p><div class="button-stack"><button id="closing-add-goal">Добавить цель</button>${canAllocate()?'<button id="closing-allocate" class="primary">Распределить по целям</button>':'<p class="muted">Для распределения по целям сначала нужен резерв на новый месяц. Можно отправить свободные деньги в резерв.</p>'}<button id="closing-reserve">Всё свободное в резерв</button></div></section>`:''}<div class="closing-submit"><button id="closing-confirm" class="primary" ${state.free?'disabled':''}>Завершить и перенести</button><p id="closing-error" role="alert"></p></div>`;
 $('#closing-back').onclick=()=>goPage('home');if($('#closing-add-goal'))$('#closing-add-goal').onclick=()=>goalForm();if($('#closing-allocate'))$('#closing-allocate').onclick=allocate;
 if($('#closing-reserve'))$('#closing-reserve').onclick=async()=>{try{await action('closing_reserve',{});}catch(e){$('#closing-error').textContent=e.message;}};
 $('#closing-confirm').onclick=async()=>{const b=$('#closing-confirm');b.disabled=true;try{await action('close_month',{});goPage('home');}catch(e){if($('#closing-error'))$('#closing-error').textContent=e.message;if(b.isConnected)b.disabled=false;}};
}
