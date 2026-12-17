/* E2 Finance unified build: original Firebase schema retained; guarded accounting operations. */
const firebaseConfig = {
  databaseURL: "https://e2-finance-default-rtdb.firebaseio.com",
  projectId: "e2-finance"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normTxt = s => String(s ?? '').toLowerCase().replace(/[أإآا]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').trim();
const fm = n => Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const cl = n => n>0?'pos':n<0?'neg':'';
const TYPES = {income:'دخل / استلام',expense:'مصروف / صرف',transfer:'تحويل',variance:'فروق أرصدة'};
const DEF_WALLETS = ['كاش','انستا باي','فودافون كاش','اتصالات كاش','حساب بنكي'];
let U=null, P=null, D={}, ym=null, view='home', editId=null, F={w:'',t:'',q:''}, dirList={}, SR={};

function okUser(p,h){return !!(p&&p.hash&&p.hash===h&&p.status!=='disabled')}
function toast(m){const t=$('toast');t.textContent=m;t.style.display='block';clearTimeout(t._h);t._h=setTimeout(()=>t.style.display='none',3200)}

/* ---------- طبقة العمل دون اتصال: كاش محلي + طابور مزامنة ---------- */
const NEEDNET='هذه العملية تحتاج اتصالاً بالإنترنت';
const OB='e2ob',sent=new Set();let ONL=navigator.onLine;
const obGet=()=>{try{return JSON.parse(localStorage.getItem(OB)||'[]')}catch(e){return[]}};
const obSet=a=>{try{localStorage.setItem(OB,JSON.stringify(a))}catch(e){}};
const cacheSave=()=>{try{localStorage.setItem('e2c:'+U.uid,JSON.stringify(D))}catch(e){}};
const cacheLoad=u=>{try{return JSON.parse(localStorage.getItem('e2c:'+u)||'null')||{}}catch(e){return{}}};
const net=(p,ms=5000)=>Promise.race([p,new Promise((_,rj)=>setTimeout(()=>rj(new Error('timeout')),ms))]);
async function getProfile(k){
  if(navigator.onLine){try{const p=(await net(db.ref('users_directory/'+k).once('value'))).val();
    if(p){try{localStorage.setItem('e2p:'+k,JSON.stringify(p))}catch(e){}}return p}catch(e){}}
  try{return JSON.parse(localStorage.getItem('e2p:'+k)||'null')}catch(e){return null}
}
function setPath(o,path,val){
  const ks=path.split('/').filter(Boolean),st=[];let c=o;
  for(let i=0;i<ks.length-1;i++){
    if(c[ks[i]]===null||typeof c[ks[i]]!=='object'){if(val===null)return;c[ks[i]]={}}
    st.push([c,ks[i]]);c=c[ks[i]];
  }
  const l=ks[ks.length-1];
  if(val===null){delete c[l];for(let i=st.length-1;i>=0;i--){const [par,k]=st[i];if(Object.keys(par[k]).length)break;delete par[k]}}
  else c[l]=val;
}
const done=id=>{obSet(obGet().filter(x=>x.id!==id));syncChip()};
function send(id,abs){
  db.ref().update(abs).then(()=>done(id)).catch(e=>{
    if(/permission/i.test(String(e&&(e.code||e.message)))){done(id);toast('رفضت قاعدة البيانات عملية محفوظة محلياً')}else console.error(e)});
}
function W(up){
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6),abs={};
  Object.entries(up).forEach(([k,v])=>{v=v===undefined?null:v;if(v!==null)v=JSON.parse(JSON.stringify(v));abs['users/'+U.uid+'/'+k]=v;setPath(D,k,v)});
  cacheSave();const ob=obGet();ob.push({id,abs});obSet(ob);sent.add(id);send(id,abs);syncChip();
  setTimeout(()=>{const ks=Object.keys(D.months||{}).sort();if(!ym||!ks.includes(ym))ym=ks.length?ks[ks.length-1]:null;render()},0);
  return Promise.resolve();
}
function replayOutbox(){
  const pre='users/'+U.uid+'/';
  obGet().forEach(e=>{if(sent.has(e.id))return;sent.add(e.id);
    Object.entries(e.abs).forEach(([k,v])=>{if(k.startsWith(pre))setPath(D,k.slice(pre.length),v)});send(e.id,e.abs)});
}
function syncChip(){
  const n=obGet().length,el=$('syncchip');if(!el)return;
  const show=!ONL||n>0;
  el.style.display=show?'flex':'none';document.body.classList.toggle('off',show);
  el.className='sync '+(ONL?'pend':'off');
  el.textContent=ONL?'⟳ جارٍ المزامنة'+(n?' ('+n+')':''):'⚠ غير متصل — يعمل محلياً'+(n?' · '+n+' بانتظار المزامنة':'');
}
db.ref('.info/connected').on('value',s=>{ONL=!!s.val();syncChip()});
addEventListener('offline',()=>{ONL=false;syncChip()});
const ref=p=>{
  const rel=p?p+'/':'',base='users/'+U.uid+(p?'/'+p:'');
  return{
    on:(...a)=>db.ref(base).on(...a),off:(...a)=>db.ref(base).off(...a),
    update(o){const up={};Object.entries(o||{}).forEach(([k,v])=>up[rel+k]=v);return W(up)},
    set(v){return W({[p]:v})},remove(){return W({[p]:null})},
    push(v){const k=db.ref(base).push().key;if(v===undefined)return{key:k};const pr=W({[rel+k]:v});pr.key=k;return pr}
  };
};


/* ---------- Auth ---------- */
const sha=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const uk=s=>s.trim().toLowerCase().replace(/[^a-z0-9_\-]/g,'');
let off=null,setup=false;
async function init(){
  $('lerr').textContent='';
  const sv=localStorage.getItem('e2s');
  if(sv){try{const {k,h}=JSON.parse(sv);const p=await getProfile(k);if(okUser(p,h))return start(k,p)}catch(e){}localStorage.removeItem('e2s')}
  try{
    setup=navigator.onLine?!(await net(db.ref('meta/admin_exists').once('value'))).val():false;
  }catch(x){setup=false;$('lerr').textContent='لا يوجد اتصال بقاعدة البيانات. يمكنك الدخول بحساب سبق استخدامه على هذا الجهاز.'}
  $('lnw').style.display=setup?'':'none';
  $('lb').textContent=setup?'إنشاء حساب الأدمن':'دخول';
}
async function doLogin(e){
  e.preventDefault();$('lerr').textContent='';
  const k=uk($('lm').value),pw=$('lp').value;
  if(!k){$('lerr').textContent='اسم المستخدم: حروف إنجليزية وأرقام فقط';return false}
  try{
    if(setup){
      if(pw.length<6){$('lerr').textContent='كلمة المرور 6 أحرف على الأقل';return false}
      const salt=crypto.randomUUID();
      await db.ref('users_directory/'+k).set({name:$('ln').value.trim()||k,username:k,role:'admin',status:'active',salt,hash:await sha(salt+pw)});
      await db.ref('meta/admin_exists').set(true);setup=false;
    }
    const p=await getProfile(k);
    if(!p||await sha(p.salt+pw)!==p.hash){$('lerr').textContent=(!p&&!navigator.onLine)?'لا يوجد اتصال، ولم يسبق الدخول بهذا الحساب على هذا الجهاز':'اسم المستخدم أو كلمة المرور غير صحيحة';return false}
    if(p.status==='disabled'){$('lerr').textContent='هذا الحساب معطّل';return false}
    if($('rememberMe').checked)localStorage.setItem('e2s',JSON.stringify({k,h:p.hash}));
    else localStorage.removeItem('e2s');
    start(k,p);
  }catch(x){$('lerr').textContent='خطأ في الاتصال أو في القواعد'}
  return false;
}
function start(k,p,t){
  if(off)off();
  U={uid:t||k};P={...p,key:k,as:t||null};D=cacheLoad(U.uid);{const ks=Object.keys(D.months||{}).sort();ym=ks.length?ks[ks.length-1]:null}view='home';replayOutbox();
  $('login-wrap').style.display='none';$('app').style.display='block';
  const ad=p.role==='admin',sp=!!t;
  $('nr').style.display=ad?'flex':'none';$('ns').style.display=sp?'none':'flex';
  $('nst').textContent='الدعم والمستخدمون';
  const r=ref(),h=r.on('value',s=>{D=s.val()||{};cacheSave();
    const ks=Object.keys(D.months||{}).sort();
    if(!ym||!ks.includes(ym))ym=ks.length?ks[ks.length-1]:null;
    render()});
  let rs=null,h2;
  if(!sp){rs=ad?db.ref('support_requests'):db.ref('support_requests/'+k);
    h2=rs.on('value',s=>{SR=ad?(s.val()||{}):(s.val()?{[k]:s.val()}:{});
      const n=Object.values(SR).filter(x=>x.status==='open').length;
      if(ad)$('nst').textContent='الدعم والمستخدمون'+(n?' ('+n+')':'');
      if(view==='support')render()})}
  off=()=>{r.off('value',h);if(rs)rs.off('value',h2)};
  render();syncChip();
}
function logout(){SR={};
  if(off)off();off=null;U=null;D={};ym=null;view='home';
  localStorage.removeItem('e2s');$('app').style.display='none';$('login-wrap').style.display='flex';$('lp').value='';init();
}

/* ---------- Calculations ---------- */
const wallets = () => Object.entries(D.wallets||{}).map(([id,w])=>({id,...w}));
const txs = m => Object.entries((D.tx||{})[m]||{}).map(([id,t])=>({id,...t})).sort((a,b)=>a.ts-b.ts);
function calc(m,list){
  const mo=(D.months||{})[m]||{}, op=mo.opening||{}, R={};
  wallets().forEach(w=>R[w.id]={name:w.name,kind:w.kind==='debt'?'debt':'wallet',active:w.active!==false,open:+op[w.id]||0,in:0,out:0});
  (list||txs(m)).forEach(t=>{
    const a=+t.amt||0;
    if(t.type==='income'&&R[t.wid])R[t.wid].in+=a;
    else if(t.type==='expense'&&R[t.wid])R[t.wid].out+=a;
    else if(t.type==='transfer'){if(R[t.wid]){if(R[t.wid].kind==='debt')R[t.wid].in+=a;else R[t.wid].out+=a}if(R[t.to]){if(R[t.to].kind==='debt')R[t.to].out+=a;else R[t.to].in+=a}}
    else if(t.type==='variance'&&R[t.wid]){a>=0?R[t.wid].in+=a:R[t.wid].out+=-a}
  });
  Object.values(R).forEach(r=>r.book=r.open+r.in-r.out);
  return R;
}
const isOpen = m => ((D.months||{})[m]||{}).status==='open';
function latestClosedMonth(){return Object.keys(D.months||{}).filter(k=>D.months[k]?.status==='closed').sort().slice(-1)[0]||null}
const canEditPeriod = m => isOpen(m)||(P?.role==='admin'&&latestClosedMonth()===m);
const nextYM = m => {let [y,n]=m.split('-').map(Number);n++;if(n>12){n=1;y++}return y+'-'+String(n).padStart(2,'0')};

/* ---------- Render ---------- */
function go(v){view=v;editId=null;render()}
function render(){
  if(!U)return;
  const navV={periods:'wallets',users:'support'}[view]||view;document.querySelectorAll('nav button[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v===navV));
  const m=$('main'),bn=P.as?`<div class="box" style="border-color:var(--gold);display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="flex:1">وضع الدعم: أنت تعدّل بيانات «${esc(U.uid)}» من حساب الأدمن</b><button class="pri" onclick="endSupport()">إنهاء الدعم والعودة</button></div>`:'';
  let h;
  if(view==='recycle'&&P.role!=='admin'){view='home';h=topBar()+homeHTML()}
  else if(!ym&&['home','journal','wallets','periods'].includes(view))h=setupHTML();
  else if(view==='wallets')h=topBar()+walletsHTML()+periodsHTML();
  else if(view==='periods')h=periodsHTML();
  else if(view==='recycle')h=recycleHTML();
  else if(view==='users')h=usersHTML();
  else if(view==='support')h=supportHTML()+(P.role==='admin'&&!P.as?usersHTML():'');
  else h=topBar()+homeHTML();
  m.innerHTML=bn+h;
  if((view==='users'||view==='support')&&P.role==='admin'&&!P.as&&$('ul'))loadUsers();if(view==='home'||view==='journal'){drawCharts();fhint()}
}
function setupHTML(){
  const d=new Date(),def=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
  return `<div class="box"><h3>ابدأ أول شهر</h3><p style="color:var(--mut)">اختر الشهر الذي تبدأ به. ستُنشأ محافظ افتراضية يمكنك تعديلها لاحقاً.</p>
  <div class="grid"><div><label>الشهر</label><input type="month" id="sm" value="${def}"></div><button class="pri" onclick="startFirst()">إنشاء الشهر</button></div></div>`;
}
async function startFirst(){
  const m=$('sm').value; if(!m)return toast('اختر الشهر');
  const up={}; 
  if(!Object.keys(D.wallets||{}).length)DEF_WALLETS.forEach(n=>up['wallets/'+ref().push().key]={name:n,kind:'wallet',active:true});
  up['months/'+m]={status:'open',opening:{}};
  await ref().update(up); ym=m;
}
function topBar(){
  const ks=Object.keys(D.months||{}).sort().reverse(), o=isOpen(ym);
  return `<div class="top"><select onchange="ym=this.value;editId=null;render()">${ks.map(k=>`<option ${k===ym?'selected':''}>${k}</option>`).join('')}</select>
  <span class="badge ${o?'open':'closed'}">${o?'مفتوح':'مغلق'}</span><span style="flex:1"></span>
  <button onclick="exportXLSX()">تصدير إلى Excel</button>
  ${!o&&canReopen()?`<button class="dng" onclick="reopenMonth('${ym}')">إعادة فتح الشهر</button>`:''}
  ${o?'<button class="pri" onclick="openClose()">إغلاق الشهر ومطابقة الأرصدة</button>':''}</div>`;
}
const isDebtPay=t=>!!t&&t.type==='transfer'&&D.wallets?.[t.to]?.kind==='debt';
function catToggle(){const b=$('fcatw');if(!b)return;const t=$('ft')?.value;b.style.display=(t==='expense'||(t==='transfer'&&D.wallets?.[$('fto')?.value]?.kind==='debt'))?'':'none';
  const l=b.querySelector('label');if(l)l.textContent=t==='transfer'?'المخصص الذي يُحسب عليه سداد الدين (اختياري)':'المخصص (اختياري)'}
function fhint(){
  const el=$('fav');if(!el||!ym)return;
  const t=$('ft').value,all=calc(ym,txs(ym).filter(x=>x.id!==editId)),r=all[$('fw').value],a=parseFloat($('fa').value)||0;
  if(!r){el.textContent='';return}
  if(r.kind==='debt'){
    el.className='hint';
    el.textContent='حساب مديونية — الرصيد الحالي دين مستحق عليك: '+fm(r.book)+'؛ التحويل منه يزيد الدين ولا يُعدّ رصيداً نقدياً متاحاً.';
    return;
  }
  const dest=t==='transfer'?all[$('fto')?.value]:null;
  const bad=(t==='expense'||t==='transfer')&&a>r.book+0.005;
  const debtBad=dest?.kind==='debt'&&a>dest.book+0.005;
  el.className='hint'+(bad||debtBad?' bad':'');
  el.textContent='الرصيد المتاح في «'+r.name+'»: '+fm(r.book)+(bad?' — المبلغ أكبر من المتاح':debtBad?' — المبلغ أكبر من الدين المتبقي ('+fm(dest.book)+')':'');
}
function txTypeChanged(){
  const t=$('ft')?.value,fw=$('fw'),old=fw?.value;
  if(!fw)return;
  const keep=old&&D.wallets?.[old]&&(t==='transfer'||D.wallets[old].kind!=='debt');
  const choices=wallets().filter(w=>w.active!==false&&(t==='transfer'||w.kind!=='debt'));
  fw.innerHTML=choices.map(w=>`<option value="${w.id}">${esc(w.name)}${w.kind==='debt'?' — مديونية':''}</option>`).join('');
  if(keep&&choices.some(w=>w.id===old))fw.value=old;
  $('tow').style.display=t==='transfer'?'':'none';
  $('fwl').textContent=t==='transfer'?'الحساب / من':'المحفظة النقدية';
  $('fsalw').style.display=t==='income'?'':'none';salToggle();
  updateTransferOptions();catToggle();fhint();
}
function updateTransferOptions(){
  const t=$('ft')?.value,fw=$('fw'),to=$('fto');
  if(!fw||!to||t!=='transfer')return;
  const src=D.wallets?.[fw.value],old=to.value;
  const choices=wallets().filter(w=>w.active!==false&&w.id!==fw.value&&!(src?.kind==='debt'&&w.kind==='debt'));
  to.innerHTML=choices.map(w=>`<option value="${w.id}">${esc(w.name)}${w.kind==='debt'?' — مديونية':''}</option>`).join('');
  if(choices.some(w=>w.id===old))to.value=old;
  catToggle();
}
async function saveTx(){
  if(!canEditPeriod(ym))return toast('لا يمكن تعديل حركات هذه الفترة؛ يسمح للأدمن بتعديل أحدث فترة مغلقة فقط');
  const t=$('ft').value,a=Math.round((parseFloat($('fa').value)||0)*100)/100,rawDate=$('fd').value,ts=new Date(rawDate).getTime();
  if(!['income','expense','transfer'].includes(t))return toast('نوع الحركة غير صحيح');
  if(!(a>0)||!Number.isFinite(a))return toast('أدخل مبلغاً صحيحاً أكبر من صفر');
  if(!rawDate||!Number.isFinite(ts))return toast('أدخل التاريخ والوقت بصورة صحيحة');
  const d=new Date(ts),dateYM=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
  if(dateYM!==ym)return toast('تاريخ الحركة يجب أن يقع داخل الشهر المختار ('+ym+')');
  const o={ts,type:t,wid:$('fw').value,amt:a,desc:$('fx').value.trim()};
  if(!o.wid||!D.wallets?.[o.wid]||D.wallets[o.wid].active===false)return toast('اختر حساباً نشطاً');
  const sourceDebt=D.wallets[o.wid].kind==='debt';
  if(t!=='transfer'&&sourceDebt)return toast('حساب المديونية لا يقبل دخلاً أو مصروفاً مباشراً؛ استخدم التحويل فقط');
  if(t==='transfer'){
    o.to=$('fto').value;
    if(!o.to||!D.wallets?.[o.to]||D.wallets[o.to].active===false)return toast('اختر حساباً مستقبلاً نشطاً');
    if(o.to===o.wid)return toast('اختر حسابين مختلفين');
    const destDebt=D.wallets[o.to].kind==='debt';
    if(sourceDebt&&destDebt)return toast('لا يمكن التحويل بين حسابَي مديونية؛ اختر حساباً نقدياً مستقبلاً');
  }
  const old=editId?txs(ym).find(x=>x.id===editId):null;
  if(editId&&!old)return toast('الحركة المطلوب تعديلها لم تعد موجودة');
  if(t==='expense'||(t==='transfer'&&D.wallets[o.to]?.kind==='debt')){const c=$('fcat')?.value;if(c&&D.months?.[ym]?.cats?.[c])o.cat=c}
  if(t==='income'&&$('fsal')?.checked){
    const cats=allocCats(D,ym);
    if(!cats.length)return toast('أضف مخصصات هذا الشهر من الإعدادات أولاً');
    if(txs(ym).some(x=>x.salary&&x.id!==editId))return toast('قيد «نزول المرتب» مسجل لهذا الشهر؛ عدّله بدل إضافة آخر');
    const split={};
    for(const c of cats){const v=Math.round((parseFloat($('fs_'+c.id)?.value)||0)*100)/100;if(v<0)return toast('حصة «'+c.name+'» لا يمكن أن تكون سالبة');split[c.id]=v}
    const diff=Math.round((a-splitSum(split))*100)/100;
    if(Math.abs(diff)>0.005)return toast('مجموع الحصص '+fm(splitSum(split))+(diff>0?' أقل من':' أكبر من')+' الراتب بمقدار '+fm(Math.abs(diff))+' — لم يُحفظ القيد');
    o.salary=true;o.split=split;if(!o.desc)o.desc='نزول المرتب';
  }
  const base=txs(ym).filter(x=>x.id!==editId),baseBalances=calc(ym,base);
  if(t==='expense'||(t==='transfer'&&!sourceDebt)){
    const available=baseBalances[o.wid]?.book??0;
    if(a>available+0.005)return toast(`الرصيد المتاح في «${baseBalances[o.wid]?.name||'الحساب'}» ${fm(available)} فقط؛ لا يمكن ${t==='transfer'?'تحويل':'صرف'} ${fm(a)}`);
  }
  if(t==='transfer'&&D.wallets[o.to].kind==='debt'){
    const debt=baseBalances[o.to]?.book??0;
    if(a>debt+0.005)return toast(`الدين المتبقي ${fm(debt)} فقط؛ لا يمكن تسجيل سداد أكبر من المديونية`);
  }
  const R2=calc(ym,[...base,{...o,id:'_new'}]);
  for(const id of new Set([o.wid,o.to,old&&old.wid,old&&old.to].filter(Boolean))){
    const r=R2[id];
    if(r&&r.book<-0.005)return toast(`لا يمكن حفظ الحركة لأنها ستجعل رصيد «${r.name}» سالباً (${fm(r.book)})`);
  }
  try{
    const txId=editId||ref().push().key,up={};up['tx/'+ym+'/'+txId]=o;
    if(old){let reason='تعديل حركة';if(!isOpen(ym)){reason=(prompt('سبب تعديل الحركة في فترة مغلقة (إجباري):')||'').trim();if(reason.length<3)return toast('اكتب سبباً واضحاً للتعديل');}up['auditLog/'+ref().push().key]={...auditActor(),action:'تعديل حركة',period:ym,transactionId:txId,reason,before:old,after:o};}
    await ref().update(up);
    editId=null;toast('تم حفظ الحركة بنجاح');render();
  }catch(err){toast('تعذر حفظ الحركة؛ لم يتم تأكيد التعديل من قاعدة البيانات');console.error(err)}
}
async function delTx(id){
  if(!canEditPeriod(ym))return toast('لا يمكن حذف حركة من هذه الفترة؛ يسمح للأدمن بتعديل أحدث فترة مغلقة فقط');
  const t=txs(ym).find(x=>x.id===id);if(!t)return;
  const after=calc(ym,txs(ym).filter(x=>x.id!==id));
  for(const w of [t.wid,t.to].filter(Boolean)){
    const r=after[w];if(r&&r.book<-0.005)return toast(`لا يمكن الحذف: سيجعل رصيد «${r.name}» سالباً (${fm(r.book)})`);
  }
  if(confirm('نقل هذه الحركة إلى سلة المحذوفات؟')){
    try{const key=ref('recycleBin').push().key,up={};up['recycleBin/'+key]={id:key,type:'transaction',originalPeriod:ym,originalId:id,transaction:t,deletedAt:Date.now(),reason:'حذف حركة من دفتر اليومية',deletedBy:auditActor(),status:'deleted'};up['tx/'+ym+'/'+id]=null;up['auditLog/'+ref().push().key]={...auditActor(),action:'نقل حركة إلى سلة المحذوفات',period:ym,transactionId:id,recycleId:key,reason:'حذف حركة'};await ref().update(up);toast('تم نقل الحركة إلى سلة المحذوفات')}catch(err){toast('تعذر نقل الحركة إلى السلة');console.error(err)}
  }
}

/* ---------- Charts (Chart.js) ---------- */
let CH={};
const PAL=['#f0b94a','#5aa9ff','#2dd4a0','#ff6b7a','#a78bfa','#f472b6','#94a3b8'];
const mk=(id,cfg)=>{if(CH[id])CH[id].destroy();CH[id]=new Chart($(id),cfg)};
const noData=id=>{const c=$(id);if(c)c.parentNode.innerHTML='<div class="empty">لا توجد بيانات بعد</div>'};
const goLed=()=>setTimeout(()=>{const e=$('led');if(e)e.scrollIntoView({behavior:'smooth',block:'start'})},60);
function drawCharts(){
  if(!window.Chart||!ym||!$('c1'))return;
  Chart.defaults.color='#8a9bb8';Chart.defaults.font.family='"IBM Plex Sans Arabic",sans-serif';Chart.defaults.borderColor='#22314f';
  const L=txs(ym),R=calc(ym),[y,mm]=ym.split('-').map(Number),dim=new Date(y,mm,0).getDate();
  const inc=Array(dim).fill(0),exp=Array(dim).fill(0),net=Array(dim).fill(0);
  L.forEach(t=>{const d=Math.min(dim-1,Math.max(0,new Date(t.ts).getDate()-1)),a=+t.amt;
    if(t.type==='income'){inc[d]+=a;net[d]+=a}else if(t.type==='expense'){exp[d]+=a;net[d]-=a}else if(t.type==='variance')net[d]+=(D.wallets?.[t.wid]?.kind==='debt'?-a:a)});
  let run=Object.values(R).reduce((q,r)=>q+(r.kind==='debt'?-r.open:r.open),0);const cum=net.map(v=>run+=v);
  const tip={rtl:true,textDirection:'rtl',callbacks:{label:c=>' '+(c.dataset.label||c.label)+': '+fm(c.chart.options.indexAxis==='y'?c.parsed.x:(c.parsed.y??c.parsed))}};
  const leg={rtl:true,labels:{usePointStyle:true,boxWidth:8}};
  if(L.length)mk('c1',{type:'bar',data:{labels:inc.map((_,i)=>i+1),datasets:[
    {label:'دخل',data:inc,backgroundColor:'#2dd4a0',borderRadius:4,order:2},
    {label:'مصروف',data:exp,backgroundColor:'#ff6b7a',borderRadius:4,order:2},
    {type:'line',label:'الرصيد التراكمي',data:cum,borderColor:'#5aa9ff',backgroundColor:'#5aa9ff22',fill:true,tension:.35,pointRadius:0,pointHoverRadius:5,yAxisID:'y1',order:1}]},
    options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:leg,tooltip:tip},
    scales:{x:{grid:{display:false},title:{display:true,text:'يوم الشهر'}},y:{beginAtZero:true,ticks:{maxTicksLimit:5}},y1:{position:'left',grid:{display:false},ticks:{maxTicksLimit:5}}}}});
  else noData('c1');
  const mp={};L.filter(t=>t.type==='expense'||isDebtPay(t)).forEach(t=>{const k=t.desc||(isDebtPay(t)?'سداد دين':'بدون بند');mp[k]=(mp[k]||0)+ +t.amt});
  let e=Object.entries(mp).sort((a,b)=>b[1]-a[1]);
  if(e.length>6){const rest=e.slice(6).reduce((q,x)=>q+x[1],0);e=e.slice(0,6);e.push(['أخرى',rest])}
  if(e.length)mk('c2',{type:'doughnut',data:{labels:e.map(x=>x[0]),datasets:[{data:e.map(x=>x[1]),backgroundColor:PAL,borderColor:'#101a2d',borderWidth:3,hoverOffset:8}]},
    options:{responsive:true,maintainAspectRatio:false,cutout:'62%',plugins:{legend:{...leg,position:'bottom'},tooltip:tip},
    onClick:(ev,els)=>{if(!els.length)return;const l=e[els[0].index][0];if(l==='أخرى')return;F.t='expense';F.q=l==='بدون بند'?'':l;setTimeout(()=>{view='journal';render();goLed()},0)}}});
  else noData('c2');
  const AB=allocBalances(L,{}),cs=allocCats(D,ym);cs.forEach(c=>{if(!AB[c.id])AB[c.id]={share:0,spent:0,bal:0}});
  const aid=Object.keys(AB),anm=id=>D.months?.[ym]?.cats?.[id]?.name||'مخصص محذوف';
  if(aid.length)mk('c4',{type:'bar',data:{labels:aid.map(anm),datasets:[
    {label:'الحصة',data:aid.map(i=>AB[i].share),backgroundColor:'#2dd4a0',borderRadius:4},
    {label:'المصروف',data:aid.map(i=>AB[i].spent),backgroundColor:'#ff6b7a',borderRadius:4}]},
    options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:leg,tooltip:{...tip,callbacks:{...tip.callbacks,afterBody:it=>{const b=AB[aid[it[0].dataIndex]].bal;return 'الرصيد: '+fm(b)+(b<-0.005?' (عجز)':'')}}}},
    scales:{x:{beginAtZero:true,ticks:{maxTicksLimit:4}},y:{grid:{display:false}}}}});
  else noData('c4');
  const w=Object.entries(R).filter(([,r])=>r.book>0);
  if(w.length)mk('c3',{type:'bar',data:{labels:w.map(([,r])=>r.name),datasets:[{label:'الرصيد',data:w.map(([,r])=>r.book),backgroundColor:w.map((_,i)=>PAL[i%PAL.length]),borderRadius:6}]},
    options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:tip},scales:{x:{beginAtZero:true,ticks:{maxTicksLimit:4}},y:{grid:{display:false}}},
    onClick:(ev,els)=>{if(!els.length)return;F.w=w[els[0].index][0];setTimeout(()=>{view='journal';render();goLed()},0)}}});
  else noData('c3');
}

/* ---------- Responsive tables → cards on small screens ---------- */
function fit(){document.querySelectorAll('table').forEach(t=>{t.classList.add('rs');
  const h=[...(t.rows[0]?t.rows[0].cells:[])].map(c=>c.textContent.trim());
  [...t.rows].slice(1).forEach(r=>[...r.cells].forEach((c,i)=>{const l=c.colSpan>1?'':(h[i]||'');if(c.dataset.l!==l)c.dataset.l=l}))})}
new MutationObserver(fit).observe(document.body,{childList:true,subtree:true});

/* ---------- Wallets ---------- */
function walletsHTML(){
  const o=isOpen(ym),op=((D.months||{})[ym]||{}).opening||{},ws=wallets();
  return `<div class="box"><h3>إدارة المحافظ والحسابات</h3>
  <div class="grid" style="margin-bottom:14px">
   <div><label>اسم الحساب الجديد</label><input id="nw" placeholder="مثال: حساب مديونية"></div>
   <div><label>نوع الحساب</label><select id="nwkind"><option value="wallet">محفظة نقدية عادية</option><option value="debt">حساب مديونية / دين عليّ</option></select></div>
   <button class="pri" onclick="addWallet()">إضافة الحساب</button>
  </div>
  <div class="tw"><table><tr><th>الاسم (عدّله مباشرة)</th><th>النوع</th><th>الحالة</th><th></th></tr>
  ${ws.map(w=>`<tr><td><input value="${esc(w.name)}" onchange="renameWallet('${w.id}',this.value)"></td>
   <td>${w.kind==='debt'?'<span class="pill variance">مديونية — لا يصرف</span>':'محفظة نقدية'}</td>
   <td><button onclick="ref('wallets/${w.id}/active').set(${w.active===false})">${w.active===false?'معطّلة — تفعيل':'نشطة — إخفاء'}</button></td>
   <td><button class="dng" onclick="delWallet('${w.id}')">حذف</button></td></tr>`).join('')||'<tr><td colspan="4" style="color:var(--mut)">لا توجد حسابات. أضف أول حساب من الأعلى.</td></tr>'}</table></div>
  <p style="color:var(--mut);font-size:13px">حساب المديونية يسجل قيمة الدين المستحق عليك. التحويل إليه يقلل الدين، والتحويل منه يزيده. لا يمكن الصرف المباشر منه.</p>
  <p style="color:var(--mut);font-size:13px">الحذف متاح فقط للحساب الذي ليس عليه حركات ولا رصيد افتتاحي. غير ذلك استخدم «إخفاء».</p></div>
  ${allocSettingsHTML()}
  <div class="box"><h3>الأرصدة الافتتاحية — ${ym}</h3>
  <div class="tw"><table><tr><th>الحساب</th><th>الرصيد الافتتاحي / الدين عند بداية الشهر</th></tr>
  ${ws.map(w=>`<tr><td>${esc(w.name)}${w.kind==='debt'?' <span class="pill variance">مديونية</span>':''}</td><td><input type="number" min="0" step="0.01" ${o?'':'disabled'} value="${op[w.id]||0}" onchange="setOpening('${w.id}',this.value)"></td></tr>`).join('')}</table></div>
  ${o?'':'<p style="color:var(--mut)">الشهر مغلق: الأرصدة الافتتاحية للقراءة فقط.</p>'}</div>`;
}

function allocSettingsHTML(){
  const cs=allocCats(D,ym),o=canEditPeriod(ym),B=allocBalances(txs(ym),{});
  return `<div class="box"><h3>مخصصات شهر ${ym}</h3><p style="color:var(--mut);font-size:13px">كل شهر له مخصصاته المستقلة (يبدأ بنسخة من أسماء الشهر السابق ثم تعدّلها). المخصصات مؤشرات فقط ولا تخصم من أرصدة المحافظ. تُدخل الحصص بالمبالغ في قيد «نزول المرتب». لا يُحذف مخصص عليه حصة أو مصروفات.</p>
  ${o?`<div class="grid" style="margin-bottom:12px"><div><label>اسم مخصص جديد</label><input id="ncn"></div><button class="pri" onclick="addCat()">إضافة مخصص</button></div>`:''}
  <div class="tw"><table><tr><th>المخصص</th><th>الحصة</th><th>المصروف</th><th></th></tr>${cs.map(c=>`<tr><td><input value="${esc(c.name)}" ${o?'':'disabled'} onchange="renameCat('${c.id}',this.value)"></td><td>${fm(B[c.id]?.share||0)}</td><td>${fm(B[c.id]?.spent||0)}</td><td>${o?`<button class="dng" onclick="delCat('${c.id}')">حذف</button>`:''}</td></tr>`).join('')||'<tr><td colspan="4" style="color:var(--mut)">لا مخصصات في هذا الشهر.</td></tr>'}</table></div></div>`;
}
async function addCat(){if(!canEditPeriod(ym))return toast('الفترة مغلقة');const n=$('ncn').value.trim();
  if(!n)return toast('اكتب اسم المخصص');if(allocCats(D,ym).some(c=>c.name===n))return toast('هذا الاسم مستخدم في هذا الشهر');
  await ref('months/'+ym+'/cats').push({name:n,order:Date.now()});render()}
function renameCat(id,v){if(!canEditPeriod(ym))return render();v=v.trim();if(!v)return render();ref('months/'+ym+'/cats/'+id+'/name').set(v);toast('تم تعديل الاسم')}
function delCat(id){if(!canEditPeriod(ym))return toast('الفترة مغلقة');
  const u=txs(ym).some(t=>t.cat===id||(t.salary&&t.split&&(+t.split[id]||0)>0));
  if(u)return toast('لا يمكن الحذف: عليه حصة أو مصروفات في هذا الشهر');
  if(confirm('حذف هذا المخصص من شهر '+ym+' فقط؟'))ref('months/'+ym+'/cats/'+id).remove().then(render)}
async function setOpening(id,value){
  if(!canEditPeriod(ym))return toast('لا يمكن تعديل رصيد هذه الفترة؛ يسمح للأدمن بأحدث فترة مغلقة فقط');
  if(!isOpen(ym))return toast('استخدم زر «تعديل الأرصدة» من صفحة الفترات لتسجيل فرق الأرصدة بأمان');
  if(txs(ym).length)return toast('لا يمكن تعديل الرصيد الافتتاحي بعد تسجيل حركات في الشهر؛ استخدم تسوية موثقة بدلاً من ذلك');
  const n=Number(value);if(!Number.isFinite(n)||n<0){toast('الرصيد الافتتاحي يجب أن يكون رقماً صفرياً أو موجباً');render();return}
  try{await ref('months/'+ym+'/opening/'+id).set(Math.round(n*100)/100);toast('تم تحديث الرصيد الافتتاحي')}catch(e){toast('تعذر تحديث الرصيد الافتتاحي')}
}

async function addWallet(){
  const n=$('nw').value.trim();
  if(!n)return toast('اكتب اسم المحفظة');
  if(wallets().some(w=>w.name===n))return toast('هذا الاسم مستخدم بالفعل');
  const kind=$('nwkind')?.value==='debt'?'debt':'wallet';await ref('wallets').push({name:n,kind,active:true});toast(kind==='debt'?'تمت إضافة حساب المديونية':'تمت إضافة المحفظة');render();
}
function renameWallet(id,v){v=v.trim();if(!v)return render();ref('wallets/'+id+'/name').set(v);toast('تم تعديل الاسم')}
async function delWallet(id){
  const used=Object.values(D.tx||{}).some(m=>Object.values(m).some(t=>t.wid===id||t.to===id));
  const bal=Object.values(D.months||{}).some(m=>(+((m.opening||{})[id])||0)!==0);
  if(used||bal)return toast('لا يمكن الحذف: عليها حركات أو رصيد. استخدم «إخفاء»');
  if(!confirm('نقل المحفظة إلى سلة المحذوفات؟'))return;
  const key=ref('recycleBin').push().key,up={};up['recycleBin/'+key]={id:key,type:'wallet',originalId:id,wallet:D.wallets[id],deletedAt:Date.now(),reason:'حذف محفظة غير مستخدمة',deletedBy:auditActor(),status:'deleted'};up['wallets/'+id]=null;
  Object.keys(D.months||{}).forEach(m=>{up['months/'+m+'/opening/'+id]=null;up['months/'+m+'/closing/'+id]=null});
  up['auditLog/'+ref().push().key]={...auditActor(),action:'نقل محفظة إلى سلة المحذوفات',walletId:id,recycleId:key,reason:'حذف محفظة غير مستخدمة'};
  try{await ref().update(up);toast('تم نقل المحفظة إلى سلة المحذوفات')}catch(e){toast('تعذر نقل المحفظة إلى السلة')}
}

/* ---------- Close month & reconcile ---------- */
function openClose(){
  if(!isOpen(ym))return toast('هذا الشهر مغلق بالفعل');
  const R=calc(ym),ent=Object.entries(R);
  if(!ent.length)return toast('أضف محفظة واحدة على الأقل قبل الإقفال');
  const nx=nextYM(ym),nxm=(D.months||{})[nx];
  if(nxm&&nxm.status==='closed')return toast('الشهر التالي '+nx+' مغلق بالفعل؛ راجع تسلسل الفترات قبل الإقفال');
  if(nxm&&Object.keys((D.tx||{})[nx]||{}).length)return toast('الشهر التالي '+nx+' يحتوي على حركات؛ لا يمكن استبدال رصيده الافتتاحي');
  if(nxm&&Object.values(nxm.opening||{}).some(v=>Math.abs(Number(v)||0)>0.005))return toast('الشهر التالي '+nx+' له أرصدة افتتاحية مسجلة؛ راجعها قبل الترحيل حتى لا تُستبدل');
  $('mbody').innerHTML=`<h3>إغلاق ${ym} ومطابقة الأرصدة</h3><p style="color:var(--mut)">أدخل الرصيد الفعلي لكل محفظة، وقيمة الدين القائمة لكل حساب مديونية. لن يتم الإقفال إذا تُرك أي رصيد فارغاً. ستُسجّل الفروق كحركات تسوية مرتبطة بعملية الإقفال، ويُرحّل الرصيد الفعلي إلى ${nx}.</p>
  <div class="tw"><table><tr><th>الحساب</th><th>الرصيد الدفتري / الدين</th><th>الرصيد الفعلي / الدين القائم</th><th>الفرق</th></tr>
  ${ent.map(([id,r])=>`<tr><td>${esc(r.name)}</td><td>${fm(r.book)}</td><td><input type="number" min="0" step="0.01" required data-id="${id}" data-b="${r.book}" value="${Math.max(0,r.book).toFixed(2)}" oninput="calcDiff()"></td><td id="d_${id}"></td></tr>`).join('')}</table></div>
  <div class="box" style="margin:14px 0 0;border-color:${isEarly(ym)?'var(--red)':'var(--line)'}">
  <h3 style="font-size:15px">التأكيد الأول: قرار القفل</h3>
  ${isEarly(ym)?'<p class="neg" style="margin:0 0 10px;font-size:13.5px">هذا الشهر لم ينتهِ بعد. قفله الآن يُعدّ قفلاً مبكراً، وبعد القفل لا يعيد فتحه إلا الأدمن.</p>':'<p style="margin:0 0 10px;font-size:13.5px;color:var(--mut)">بعد القفل لا يعيد فتح الشهر إلا الأدمن.</p>'}
  <label style="display:flex;gap:10px;align-items:flex-start;color:var(--tx);font-size:14px;cursor:pointer"><input type="checkbox" id="cc" style="width:20px;height:20px;margin-top:2px;flex:none"><span>أنا متأكد من رغبتي في قفل شهر ${ym}${isEarly(ym)?' قبل موعده (نهاية الشهر)':''}</span></label>
  <div style="margin-top:10px"><label>${isEarly(ym)?'سبب القفل المبكر (إجباري)':'ملاحظة على القفل (اختياري)'}</label><input id="cr" maxlength="200"></div>
  <h3 style="font-size:15px;margin-top:16px">التأكيد الثاني: كلمة مرور حسابك</h3><input type="password" id="cp" autocomplete="current-password" placeholder="كلمة المرور"><div id="cerr" class="neg" style="margin-top:8px;font-size:13.5px;min-height:18px"></div></div>
  <p style="display:flex;gap:8px;margin-top:12px"><button class="pri" onclick="confirmClose()">تأكيد الإغلاق</button><button onclick="$('modal').style.display='none'">إلغاء</button></p>`;
  $('modal').style.display='block';cfail=0;calcDiff();
}
function calcDiff(){
  document.querySelectorAll('#mbody input[data-id]').forEach(i=>{
    const actual=Number(i.value),book=Number(i.dataset.b),d=Math.round((actual-book)*100)/100,c=$('d_'+i.dataset.id);
    c.className=cl(d);c.textContent=!i.value?'أدخل الرصيد الفعلي':d>0?'زيادة / فائض '+fm(d):d<0?'عجز / نقص '+fm(-d):'مطابق تماماً';
  });
}
let cfail=0;
const cerr=m=>{$('cerr').textContent=m;return false};
const isEarly=m=>{const [y,n]=m.split('-').map(Number);return Date.now()<new Date(y,n,1).getTime()};
async function confirmClose(){
  if(cfail>=5)return cerr('تم تجاوز عدد المحاولات. أغلق النافذة وحاول لاحقاً.');
  if(!isOpen(ym))return cerr('هذا الشهر لم يعد مفتوحاً. حدّث الصفحة قبل المتابعة.');
  const early=isEarly(ym),why=$('cr').value.trim(),pw=$('cp').value;
  if(!$('cc').checked)return cerr('ضع علامة صح لتأكيد رغبتك في قفل الشهر.');
  if(early&&why.length<5)return cerr('سبب القفل المبكر إجباري (5 أحرف على الأقل).');
  if(!pw)return cerr('أدخل كلمة مرور حسابك للتأكيد.');
  const inputs=[...document.querySelectorAll('#mbody input[data-id]')];
  if(!inputs.length)return cerr('لا توجد محافظ لمطابقة أرصدتها.');
  for(const i of inputs){if(i.value.trim()===''||!Number.isFinite(Number(i.value))||Number(i.value)<0)return cerr('أدخل رصيداً فعلياً صحيحاً وغير سالب لكل المحافظ.');}
  const u=await getProfile(P.key);
  if(!u||await sha(u.salt+pw)!==u.hash){cfail++;return cerr('كلمة المرور غير صحيحة'+(cfail>=5?'. تم قفل المحاولات.':' (المحاولة '+cfail+' من 5).'));}
  const R=calc(ym),up={},closing={},opening={},nx=nextYM(ym),nxm=(D.months||{})[nx];
  if(nxm&&nxm.status==='closed')return cerr('الشهر التالي مغلق بالفعل؛ لا يمكن الترحيل إليه.');
  if(nxm&&Object.keys((D.tx||{})[nx]||{}).length)return cerr('الشهر التالي يحتوي على حركات؛ لن يتم استبدال افتتاحيته.');
  if(nxm&&Object.values(nxm.opening||{}).some(v=>Math.abs(Number(v)||0)>0.005))return cerr('الشهر التالي له أرصدة افتتاحية مسجلة؛ لن نستبدلها تلقائياً. راجع الفترات أولاً.');
  const actuals={};inputs.forEach(i=>actuals[i.dataset.id]=Math.round(Number(i.value)*100)/100);
  const closeAt=Date.now();
  for(const [id,r] of Object.entries(R)){
    if(!(id in actuals))return cerr('تعذر مطابقة جميع المحافظ؛ أعد فتح نافذة الإقفال.');
    const a=actuals[id],d=Math.round((a-r.book)*100)/100;
    closing[id]={book:r.book,actual:a,diff:d};opening[id]=a;
    if(d!==0){
      const key=ref().push().key;
      up['tx/'+ym+'/'+key]={ts:closeAt,type:'variance',wid:id,amt:d,desc:'فروق أرصدة',closeAdjustment:true,closeFor:ym,closeAt};
    }
  }
  up['months/'+ym+'/status']='closed';
  up['months/'+ym+'/closes/'+ref().push().key]={ts:closeAt,by:P.name+(P.as?' (دعم)':''),early,reason:why};
  up['months/'+ym+'/closedAt']=closeAt;up['months/'+ym+'/closing']=closing;
  const cp={};Object.entries((D.months?.[ym]||{}).cats||{}).forEach(([k,c])=>cp[k]={name:c.name,order:c.order||0});
  if(nxm){up['months/'+nx+'/opening']=opening;if(!nxm.cats&&Object.keys(cp).length)up['months/'+nx+'/cats']=cp}else up['months/'+nx]={status:'open',opening,...(Object.keys(cp).length?{cats:cp}:{})};
  try{await ref().update(up);ym=nx;$('modal').style.display='none';toast('تم إغلاق '+(Object.keys(closing).length)+' محفظة وترحيل الأرصدة إلى '+nx)}
  catch(err){cerr('تعذر تأكيد الإقفال من قاعدة البيانات؛ لم نعتبر العملية ناجحة.');console.error(err)}
}

/* ---------- Excel export (ExcelJS: تنسيق احترافي) ---------- */
async function saveBlob(blob,name){
  try{const f=new File([blob],name,{type:blob.type});
    if(/Android|iPhone|iPad/i.test(navigator.userAgent)&&navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:name});return}
  }catch(e){if(e&&e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}
async function exportXLSX(){
  try{
    if(!window.ExcelJS)return toast('مكتبة التصدير غير متاحة');
    if(!ym||!(D.months||{})[ym])return toast('لا يوجد شهر محدد للتصدير');
    const R=calc(ym),L=txs(ym),mo=D.months[ym]||{},cls=mo.closing||{},nm=id=>((D.wallets||{})[id]||{}).name||'';
    const NAVY='FF0B1220',GOLD='FFF0B94A',HEAD='FF1E3A5F',ZEB='FFF3F6FB',LINE='FFD3DAE6',GRN='FF0E9F6E',RED='FFDC2626',AMB='FFB7791F',BLU='FF2563EB',FONT='Tahoma';
    const thin={style:'thin',color:{argb:LINE}},box={top:thin,left:thin,bottom:thin,right:thin},NUM='#,##0.00;[Red]-#,##0.00;0.00';
    const fill=c=>({type:'pattern',pattern:'solid',fgColor:{argb:c}});
    const who=P.as?U.uid:(P.name||U.uid),rd=v=>Math.round(v*100)/100;
    const wb=new ExcelJS.Workbook();wb.creator='ميزانيتي';wb.created=new Date();
    function frame(ws,title,cols,widths){
      const n=widths.length;
      ws.views=[{rightToLeft:true,showGridLines:false,state:'frozen',ySplit:4}];
      widths.forEach((w,i)=>ws.getColumn(i+1).width=w);
      ws.mergeCells(1,1,1,n);const t=ws.getCell(1,1);t.value=title;t.font={name:FONT,size:16,bold:true,color:{argb:GOLD}};t.fill=fill(NAVY);t.alignment={horizontal:'center',vertical:'middle'};ws.getRow(1).height=34;
      ws.mergeCells(2,1,2,n);const s2=ws.getCell(2,1);s2.value='الشهر: '+ym+'   •   الحساب: '+who+'   •   تاريخ التصدير: '+new Date().toLocaleString('ar-EG');s2.font={name:FONT,size:10,color:{argb:'FFCBD5E1'}};s2.fill=fill(NAVY);s2.alignment={horizontal:'center',vertical:'middle'};ws.getRow(2).height=22;
      ws.getRow(3).height=8;
      const h=ws.getRow(4);cols.forEach((c,i)=>{const x=h.getCell(i+1);x.value=c;x.font={name:FONT,size:11,bold:true,color:{argb:'FFFFFFFF'}};x.fill=fill(HEAD);x.alignment={horizontal:'center',vertical:'middle',wrapText:true};x.border=box});h.height=28;
      ws.autoFilter={from:{row:4,column:1},to:{row:4,column:n}};
      ws.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0};
      ws.headerFooter.oddFooter='&Cصفحة &P من &N';
    }
    function cell(ws,r,c,v,o={}){const x=ws.getCell(r,c);x.value=v;x.font={name:FONT,size:10.5,bold:!!o.bold,color:{argb:o.color||'FF1F2937'}};x.border=box;x.alignment={horizontal:o.h||'center',vertical:'middle',wrapText:!!o.wrap};if(o.fill)x.fill=fill(o.fill);if(o.fmt)x.numFmt=o.fmt;return x}
    const TC={income:[GRN,'FFE7F8F1'],expense:[RED,'FFFDECEC'],transfer:[BLU,'FFEAF2FF'],variance:[AMB,'FFFFF6E0']};

    /* ---- Journal ---- */
    const J=wb.addWorksheet('Journal',{properties:{tabColor:{argb:GOLD}}});
    frame(J,'ميزانيتي — دفتر اليومية',['التاريخ','الوقت','نوع الحركة','المحفظة / التحويل','المبلغ','الوصف / السبب','الرصيد التراكمي','المخصص'],[13,11,17,28,15,36,18,18]);
    let run=rd(Object.values(R).reduce((q,r)=>q+(r.kind==='debt'?-1:1)*(+r.open||0),0));
    const f0=ZEB;
    cell(J,5,1,'',{fill:f0});cell(J,5,2,'',{fill:f0});cell(J,5,3,'رصيد افتتاحي',{bold:true,fill:f0});cell(J,5,4,'إجمالي الأرصدة الافتتاحية',{fill:f0});cell(J,5,5,'',{fill:f0});cell(J,5,6,'',{fill:f0});cell(J,5,7,run,{bold:true,fill:f0,fmt:NUM});cell(J,5,8,'',{fill:f0});
    L.forEach((t,i)=>{
      const r=6+i,d=new Date(t.ts||Date.now()),amt=Number(t.amt)||0,z=i%2?ZEB:undefined,tc=TC[t.type]||[ 'FF1F2937','FFFFFFFF'];
      run=rd(run+(t.type==='income'?amt:t.type==='expense'?-amt:t.type==='variance'?(D.wallets?.[t.wid]?.kind==='debt'?-amt:amt):0));
      cell(J,r,1,new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())),{fill:z,fmt:'yyyy-mm-dd'});
      cell(J,r,2,(d.getHours()*3600+d.getMinutes()*60+d.getSeconds())/86400,{fill:z,fmt:'hh:mm'});
      cell(J,r,3,TYPES[t.type]||t.type||'',{bold:true,color:tc[0],fill:tc[1]});
      cell(J,r,4,t.type==='transfer'?nm(t.wid)+' ← '+nm(t.to):nm(t.wid),{h:'right',fill:z});
      cell(J,r,5,amt,{bold:true,color:tc[0],fill:z,fmt:NUM});
      cell(J,r,6,t.desc||'',{h:'right',wrap:true,fill:z});
      cell(J,r,7,run,{fill:z,fmt:NUM});cell(J,r,8,t.salary?'توزيع نزول المرتب':t.cat?((mo.cats||{})[t.cat]?.name||'مخصص محذوف'):'',{fill:z});
    });
    const a=6,b=Math.max(6,5+L.length),sr=6+L.length+1,TI=TYPES.income,TE=TYPES.expense;
    const inc=rd(L.filter(t=>t.type==='income').reduce((q,t)=>q+(+t.amt||0),0)),exp=rd(L.filter(t=>t.type==='expense').reduce((q,t)=>q+(+t.amt||0),0));
    [['إجمالي الدخل',L.length?`SUMIF($C$${a}:$C$${b},"${TI}",$E$${a}:$E$${b})`:null,inc,GRN],['إجمالي المصروفات',L.length?`SUMIF($C$${a}:$C$${b},"${TE}",$E$${a}:$E$${b})`:null,exp,RED],['صافي الشهر (دخل − مصروف)',`E${sr}-E${sr+1}`,rd(inc-exp),BLU],['إجمالي التحويلات (خارج الدخل والمصروف)',L.length?`SUMIF($C$${a}:$C$${b},"${TYPES.transfer}",$E$${a}:$E$${b})`:null,rd(L.filter(t=>t.type==='transfer').reduce((q,t)=>q+(+t.amt||0),0)),BLU]].forEach(([lb,fm2,res,col],i)=>{
      J.mergeCells(sr+i,3,sr+i,4);cell(J,sr+i,3,lb,{bold:true,fill:'FFEEF2F8'});cell(J,sr+i,4,'',{fill:'FFEEF2F8'});
      cell(J,sr+i,5,fm2?{formula:fm2,result:res}:res,{bold:true,color:col,fmt:NUM,fill:'FFEEF2F8'});
    });

    /* ---- Reconciliation & Closing ---- */
    const C=wb.addWorksheet('Reconciliation & Closing',{properties:{tabColor:{argb:GRN}}});
    frame(C,'ميزانيتي — المطابقة والإقفال',['الحساب (المديونية = دين مستحق)','الرصيد الافتتاحي','إجمالي الداخل','إجمالي الخارج','الرصيد الدفتري','الرصيد الفعلي','فروق أرصدة','الحالة','المرحّل للشهر التالي'],[24,17,17,17,17,17,17,16,19]);
    const ents=Object.entries(R);let tot=[0,0,0,0,0,0,0];
    ents.forEach(([id,r],i)=>{
      const row=5+i,c=cls[id],z=i%2?ZEB:undefined,diff=c?c.diff:null;
      cell(C,row,1,r.name+(r.kind==='debt'?' — مديونية':' — نقدي'),{h:'right',bold:true,fill:z});
      cell(C,row,2,rd(r.open),{fill:z,fmt:NUM});cell(C,row,3,rd(r.in),{fill:z,fmt:NUM});cell(C,row,4,rd(r.out),{fill:z,fmt:NUM});
      cell(C,row,5,{formula:`B${row}+C${row}-D${row}`,result:rd(r.book)},{bold:true,fill:z,fmt:NUM});
      cell(C,row,6,c?c.actual:'',{fill:z,fmt:NUM});
      cell(C,row,7,c?{formula:`F${row}-E${row}`,result:diff}:'',{bold:true,color:diff>0?GRN:diff<0?RED:'FF1F2937',fill:z,fmt:NUM});
      cell(C,row,8,!c?'لم يُغلق بعد':diff>0?'زيادة / فائض':diff<0?'عجز / نقص':'مطابق',{bold:true,color:!c?'FF6B7280':diff>0?GRN:diff<0?RED:BLU,fill:z});
      cell(C,row,9,c?c.actual:'',{fill:z,fmt:NUM});
      tot[0]+=r.open;tot[1]+=r.in;tot[2]+=r.out;tot[3]+=r.book;if(c){tot[4]+=c.actual;tot[5]+=c.diff;tot[6]+=c.actual}
    });
    const tr=5+ents.length,e1=tr-1,hasC=Object.keys(cls).length>0;
    cell(C,tr,1,'الإجمالي',{bold:true,fill:'FFE2E8F2',h:'right'});
    [2,3,4,5,6,7,9].forEach((col,k)=>{const L2=String.fromCharCode(64+col),v=[tot[0],tot[1],tot[2],tot[3],tot[4],tot[5],tot[6]][k];
      cell(C,tr,col,(col>=6&&!hasC)?'':{formula:`SUM(${L2}5:${L2}${e1})`,result:rd(v)},{bold:true,fill:'FFE2E8F2',fmt:NUM,color:col===7?(tot[5]>0?GRN:tot[5]<0?RED:'FF1F2937'):'FF1F2937'})});
    cell(C,tr,8,'',{fill:'FFE2E8F2'});
    for(let c=1;c<=9;c++)C.getCell(tr,c).border={...box,top:{style:'double',color:{argb:HEAD}}};

    const AS=wb.addWorksheet('Allocations',{properties:{tabColor:{argb:AMB}}});
    frame(AS,'ميزانيتي — المخصصات (مؤشرات لا أرصدة فعلية)',['المخصص','حصة نزول المرتب','المصروف المرتبط','رصيد المخصص','الحالة'],[26,18,18,18,14]);
    const AB=allocBalances(L,{});allocCats(D,ym).forEach(c=>{if(!AB[c.id])AB[c.id]={share:0,spent:0,bal:0}});
    const aids=Object.keys(AB),at=[0,0];
    aids.forEach((id,i)=>{const r=5+i,b=AB[id],z=i%2?ZEB:undefined,bad=b.bal<-0.005;
      cell(AS,r,1,(mo.cats||{})[id]?.name||'مخصص محذوف',{h:'right',bold:true,fill:z});cell(AS,r,2,b.share,{fill:z,fmt:NUM});cell(AS,r,3,b.spent,{fill:z,fmt:NUM});
      cell(AS,r,4,{formula:`B${r}-C${r}`,result:b.bal},{bold:true,fill:z,fmt:NUM,color:bad?RED:GRN});cell(AS,r,5,bad?'عجز':'موجب',{bold:true,color:bad?RED:GRN,fill:z});at[0]+=b.share;at[1]+=b.spent});
    if(aids.length){const t=5+aids.length,tf={bold:true,fill:'FFE2E8F2',fmt:NUM};cell(AS,t,1,'الإجمالي',{bold:true,fill:'FFE2E8F2',h:'right'});
      cell(AS,t,2,{formula:`SUM(B5:B${t-1})`,result:rd(at[0])},tf);cell(AS,t,3,{formula:`SUM(C5:C${t-1})`,result:rd(at[1])},tf);cell(AS,t,4,{formula:`B${t}-C${t}`,result:rd(at[0]-at[1])},tf);cell(AS,t,5,'',{fill:'FFE2E8F2'})}
    const buf=await wb.xlsx.writeBuffer();
    await saveBlob(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'E2-Finance-'+ym+'.xlsx');
    toast('تم تصدير ملف Excel');
  }catch(err){console.error('Excel export error:',err);toast('حدث خطأ أثناء تصدير ملف Excel')}
}

/* ---------- Admin: users ---------- */
function usersHTML(){
  return `<div class="box"><h3>إضافة مستخدم</h3><div class="grid">
  <div><label>الاسم</label><input id="un"></div><div><label>اسم المستخدم (إنجليزي)</label><input id="ue" autocapitalize="none"></div>
  <div><label>كلمة المرور (6 أحرف فأكثر)</label><input id="up" type="password" autocomplete="new-password"></div>
  <div><label>الدور</label><select id="ur"><option value="user">مستخدم</option><option value="admin">أدمن</option></select></div>
  <button class="pri" onclick="addUser()">إنشاء الحساب</button></div></div>
  <div class="box"><h3>المستخدمون</h3><div class="tw" id="ul">جارٍ التحميل…</div></div>`;
}
async function loadUsers(){if(!navigator.onLine)return toast(NEEDNET);
  if(P.role!=='admin')return;
  try{
    dirList=(await db.ref('users_directory').once('value')).val()||{};
    $('ul').innerHTML=`<table><tr><th>الاسم</th><th>اسم المستخدم</th><th>الدور</th><th>الحالة</th><th></th></tr>`+
    Object.entries(dirList).map(([id,u])=>`<tr><td>${esc(u.name)}</td><td>${esc(id)}</td><td>${u.role==='admin'?'أدمن':'مستخدم'}</td>
    <td class="${u.status==='disabled'?'neg':'pos'}">${u.status==='disabled'?'معطّل':'نشط'}</td>
    <td>
      <button onclick="resetPw('${id}')">كلمة مرور جديدة</button>
      ${id===U.uid?'':`<button onclick="toggleUser('${id}')">${u.status==='disabled'?'تفعيل':'تعطيل'}</button> <button class="dng" onclick="deleteUser('${id}')">حذف</button>`}
    </td></tr>`).join('')+'</table>';
  }catch(x){$('ul').textContent='تعذر تحميل القائمة'}
}
async function toggleUser(id){if(!navigator.onLine)return toast(NEEDNET);
  await db.ref('users_directory/'+id+'/status').set(dirList[id].status==='disabled'?'active':'disabled');loadUsers();
}
async function deleteUser(id){if(!navigator.onLine)return toast(NEEDNET);
  if(P.role!=='admin')return toast('للأدمن فقط');
  if(!id||id===U.uid)return toast('لا يمكن حذف حسابك الحالي');
  const targetUser=dirList[id];
  if(!targetUser)return toast('المستخدم غير موجود');
  if(!confirm(`هل أنت متأكد من حذف المستخدم «${targetUser.name || id}» (${id}) من دليل المستخدمين؟ (ستظل بياناته المالية محفوظة في قاعدة البيانات)`))return;
  try{
    await db.ref('users_directory/'+id).remove();
    toast('تم حذف المستخدم من الدليل');
    loadUsers();
  }catch(err){
    console.error(err);
    toast('تعذر حذف المستخدم');
  }
}
async function resetPw(id){if(!navigator.onLine)return toast(NEEDNET);
  const pw=prompt('كلمة المرور الجديدة (6 أحرف فأكثر)');
  if(!pw||pw.length<6)return;
  const salt=crypto.randomUUID();
  await db.ref('users_directory/'+id).update({salt,hash:await sha(salt+pw)});toast('تم تغيير كلمة المرور');
}
async function addUser(){if(!navigator.onLine)return toast(NEEDNET);
  const n=$('un').value.trim(),k=uk($('ue').value),p=$('up').value,r=$('ur').value;
  if(!n||!k||p.length<6)return toast('أكمل الاسم واسم المستخدم وكلمة مرور من 6 أحرف');
  try{
    if((await db.ref('users_directory/'+k).once('value')).exists())return toast('اسم المستخدم موجود بالفعل');
    const salt=crypto.randomUUID();
    await db.ref('users_directory/'+k).set({name:n,username:k,role:r,status:'active',salt,hash:await sha(salt+p)});
    toast('تم إنشاء الحساب');render();
  }catch(x){toast('تعذر الإنشاء')}
}

/* ---------- Periods / reopen / support ---------- */
const canReopen=()=>P&&P.role==='admin';
const ST={open:'بانتظار الدعم',active:'جلسة دعم نشطة',done:'تم الحل'};
const dts=t=>new Date(t).toLocaleString('ar-EG',{dateStyle:'short',timeStyle:'short'});
function periodsHTML(){
  const ks=Object.keys(D.months||{}).sort().reverse(),can=canReopen(),latest=latestClosedMonth(),lg=[];
  ks.forEach(k=>{Object.values(D.months[k].reopens||{}).forEach(r=>lg.push({k,act:'إعادة فتح',...r}));Object.values(D.months[k].closes||{}).forEach(c=>lg.push({k,act:c.early?'إغلاق مبكر':'إغلاق',ts:c.ts,by:c.by,reason:c.reason||'—'}))});
  lg.sort((a,b)=>b.ts-a.ts);
  return `<div class="box"><h3>الفترات</h3><div class="tw"><table><tr><th>الشهر</th><th>الحالة</th><th>إجمالي الدفتري</th><th>مرات إعادة الفتح</th><th>إجراءات الأدمن</th></tr>
  ${ks.map(k=>{const m=D.months[k],o=m.status==='open',tot=Object.values(calc(k)).reduce((a,r)=>a+r.book,0);
   return `<tr><td>${esc(m.label||k)}<small style="display:block;color:var(--mut)">${esc(m.displayDate||k)}</small></td><td><span class="badge ${o?'open':'closed'}">${o?'مفتوح':'مغلق'}</span></td><td>${fm(tot)}</td><td>${Object.keys(m.reopens||{}).length}</td>
   <td><button onclick="ym='${k}';go('home')">عرض</button> ${can?`<button onclick="editPeriodMeta('${k}')">تعديل الاسم/التاريخ</button> <button class="dng" onclick="deletePeriodFlow('${k}')">حذف الفترة</button> ${!o&&latest===k?`<button onclick="editPeriodBalances('${k}')">تعديل الأرصدة</button>`:''} ${!o&&latest===k?`<button onclick="reopenMonth('${k}')">إعادة فتح</button>`:''}`:''}</td></tr>`}).join('')}</table></div>
  ${can?'<p style="color:var(--mut);font-size:13px">الأدمن يستطيع تعديل بيانات الفترات المفتوحة. أحدث فترة مغلقة فقط تقبل تعديل الحركات والأرصدة؛ تعديل الأرصدة يسجل قيد «فرق أرصدة» ويرحّل الأثر للفترات التالية. الفترات المغلقة الأقدم يقتصر تعديلها على الاسم/التاريخ.</p>':'<p style="color:var(--mut);font-size:13px">إدارة الفترات وتعديلها متاحة للأدمن فقط.</p>'}</div>
  <div class="box"><h3>سجل الإغلاق وإعادة الفتح والتعديلات</h3><div class="tw"><table><tr><th>الشهر</th><th>الإجراء</th><th>التاريخ</th><th>بواسطة</th><th>السبب / الملاحظة</th></tr>
  ${lg.map(r=>`<tr><td>${r.k}</td><td>${r.act}</td><td>${dts(r.ts)}</td><td>${esc(r.by)}</td><td style="white-space:normal">${esc(r.reason)}</td></tr>`).join('')||'<tr><td colspan="5" style="color:var(--mut)">لا يوجد سجل بعد.</td></tr>'}</table></div></div>`;
}

function auditActor(){return {uid:U.uid,username:P.key||'',name:P.name||'',support:!!P.as,at:Date.now()}}
async function verifyAdminPassword(pw){const u=await getProfile(P.key);return !!(u&&u.salt&&u.hash&&await sha(u.salt+pw)===u.hash)}
function downloadJSON(name,obj){const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}
function editPeriodMeta(m){
 if(P.role!=='admin')return toast('للأدمن فقط');
 const old=D.months?.[m];if(!old)return;
 const label=prompt('اسم/وصف الفترة',old.label||m);if(label===null)return;
 const displayDate=prompt('تاريخ العرض (اختياري — مثال 2026-12)',old.displayDate||m);if(displayDate===null)return;
 const reason=(prompt('سبب تعديل بيانات الفترة (إجباري)')||'').trim();if(reason.length<3)return toast('اكتب سبباً واضحاً للتعديل');
 const nextLabel=label.trim()||m,nextDate=displayDate.trim()||m;
 ref('months/'+m).update({label:nextLabel,displayDate:nextDate}).then(()=>ref('auditLog').push({...auditActor(),action:'تعديل اسم/تاريخ الفترة',period:m,reason,changes:{label:{from:old.label||m,to:nextLabel},displayDate:{from:old.displayDate||m,to:nextDate}}})).then(()=>toast('تم تعديل بيانات الفترة وتسجيل العملية')).catch(()=>toast('تعذر حفظ تعديل الفترة'));
}
async function editPeriodBalances(m){
 if(P.role!=='admin'||latestClosedMonth()!==m)return toast('تعديل الأرصدة متاح لأحدث فترة مغلقة فقط');
 const R=calc(m),changes={},why=(prompt('سبب تعديل الأرصدة (إجباري)')||'').trim();
 if(why.length<3)return toast('اكتب سبب التعديل');
 for(const [id,r] of Object.entries(R)){
  const raw=prompt('الرصيد الجديد المطلوب لمحفظة '+r.name+'\nالرصيد الدفتري الحالي: '+fm(r.book),String(r.book));
  if(raw===null)return;const n=Number(raw);if(!Number.isFinite(n)||n<0)return toast('قيمة غير صحيحة للمحفظة '+r.name);
  const d=Math.round((n-r.book)*100)/100;if(d)changes[id]={name:r.name,old:r.book,new:n,diff:d};
 }
 if(!Object.keys(changes).length)return toast('لم يتم إدخال أي تغيير');
 if(!confirm('سيتم تسجيل فروق التعديل كحركات «فرق أرصدة» وترحيلها للفترات التالية المفتوحة. متابعة؟'))return;
 const up={},now=Date.now(),nextKeys=Object.keys(D.months||{}).filter(k=>k>m&&((D.months[k]||{}).status==='open')).sort();
 for(const [id,c] of Object.entries(changes)){
  const key=ref().push().key;up['tx/'+m+'/'+key]={ts:now,type:'variance',wid:id,amt:c.diff,desc:'فرق أرصدة — تعديل رصيد',balanceAdjustment:true,adjustmentFor:m,adjustmentAt:now};
  for(const k of nextKeys){const op=Number((D.months[k].opening||{})[id])||0;up['months/'+k+'/opening/'+id]=Math.round((op+c.diff)*100)/100;}
 }
 up['auditLog/'+ref().push().key]={...auditActor(),action:'تعديل أرصدة فترة مغلقة',period:m,reason:why,changes};
 try{await ref().update(up);toast('تم تسجيل «فرق أرصدة» وترحيل الأثر للفترات التالية');render()}catch(e){toast('تعذر حفظ تعديل الأرصدة؛ لم يتم تأكيد العملية');console.error(e)}
}
async function deletePeriodFlow(m){
 if(P.role!=='admin')return toast('حذف الفترات للأدمن فقط');
 const mo=D.months?.[m];if(!mo)return toast('الفترة غير موجودة');
 const reason=(prompt('اكتب سبب حذف الفترة (من 50 إلى 5000 حرف):')||'').trim();if(reason.length<50||reason.length>5000)return toast('سبب الحذف يجب أن يكون من 50 إلى 5000 حرف');
 const pw=prompt('أدخل كلمة مرور حساب الأدمن لتأكيد الحذف:');if(!pw)return toast('تم إلغاء الحذف');
 try{if(!await verifyAdminPassword(pw))return toast('كلمة المرور غير صحيحة');}catch(e){return toast('تعذر التحقق من كلمة المرور')}
 const snapshot={period:m,month:mo,transactions:(D.tx||{})[m]||{},wallets:D.wallets||{},relatedAudit:Object.fromEntries(Object.entries(D.auditLog||{}).filter(([k,v])=>v.period===m)),capturedAt:Date.now(),ownerUid:U.uid,reason,actor:auditActor(),schema:'E2-period-backup-v1'};
 downloadJSON('E2-Backup-Period-'+m+'.json',snapshot);
 if(!confirm('تم تجهيز نسخة JSON كاملة للتنزيل. تأكد من حفظها على جهازك. بعد التأكيد ستُنقل الفترة إلى سلة المحذوفات ولن تُحذف نهائياً. هل حفظت النسخة وتريد المتابعة؟'))return;
 const id=ref('recycleBin').push().key,up={};
 up['recycleBin/'+id]={id,type:'period',originalPeriod:m,snapshot,reason,deletedAt:Date.now(),deletedBy:auditActor(),status:'deleted'};
 up['months/'+m]=null;up['tx/'+m]=null;
 up['auditLog/'+ref().push().key]={...auditActor(),action:'نقل فترة إلى سلة المحذوفات',period:m,reason,recycleId:id,backup:'JSON downloaded'};
 try{await ref().update(up);toast('نُقلت الفترة إلى سلة المحذوفات ويمكن استعادتها');if(ym===m)ym=Object.keys(D.months||{}).filter(k=>k!==m).sort().slice(-1)[0]||null;render()}catch(e){toast('تعذر نقل الفترة؛ لم يتم تأكيد الحذف');console.error(e)}
}
function recycleHTML(){
 const items=Object.entries(D.recycleBin||{}).sort((a,b)=>(b[1].deletedAt||0)-(a[1].deletedAt||0));
 return `<div class="box"><h3>سلة المحذوفات</h3><p style="color:var(--mut)">هذه السلة تخص الحساب المفتوح حالياً. أثناء الدعم يرى الأدمن سلة الحساب الذي يدعمه، وعند العودة لحسابه تظهر سلة الأدمن.</p><div class="tw"><table><tr><th>العنصر</th><th>تاريخ الحذف</th><th>السبب</th><th>الإجراءات</th></tr>${items.map(([id,x])=>`<tr><td>${x.type==='period'?'فترة '+esc(x.originalPeriod):esc(x.label||x.type||'عنصر')}</td><td>${dts(x.deletedAt||0)}</td><td style="white-space:normal">${esc(x.reason||'—')}</td><td><button class="pri" onclick="restoreRecycle('${id}')">استعادة</button> <button class="dng" onclick="purgeRecycle('${id}')">حذف نهائي</button></td></tr>`).join('')||'<tr><td colspan="4">سلة المحذوفات فارغة.</td></tr>'}</table></div></div>`;
}
async function restoreRecycle(id){
 if(P.role!=='admin')return toast('للأدمن فقط');const x=D.recycleBin?.[id];if(!x)return toast('العنصر غير موجود');
 if(x.type==='period'){
  const m=x.originalPeriod;if(D.months?.[m])return toast('توجد فترة نشطة بنفس الشهر؛ لا يمكن الاستعادة فوقها');
  const up={};up['months/'+m]=x.snapshot.month;up['tx/'+m]=x.snapshot.transactions||{};up['recycleBin/'+id]=null;
  up['auditLog/'+ref().push().key]={...auditActor(),action:'استعادة فترة من سلة المحذوفات',period:m,recycleId:id,reason:'استعادة'};
  try{await ref().update(up);ym=m;toast('تمت استعادة الفترة وحركاتها بالكامل');render()}catch(e){toast('تعذرت الاستعادة')}
 }else if(x.type==='wallet'){if(D.wallets?.[x.originalId])return toast('توجد محفظة بنفس المعرف؛ لا يمكن الاستعادة فوقها');const up={};up['wallets/'+x.originalId]=x.wallet;up['recycleBin/'+id]=null;up['auditLog/'+ref().push().key]={...auditActor(),action:'استعادة محفظة من سلة المحذوفات',walletId:x.originalId,recycleId:id};try{await ref().update(up);toast('تمت استعادة المحفظة');render()}catch(e){toast('تعذرت الاستعادة')}}else if(x.type==='transaction'){const m=x.originalPeriod;if(!D.months?.[m])return toast('الفترة الأصلية غير موجودة؛ استعد الفترة أولاً');if(D.tx?.[m]?.[x.originalId])return toast('توجد حركة بنفس المعرف؛ لا يمكن الاستعادة فوقها');const up={};up['tx/'+m+'/'+x.originalId]=x.transaction;up['recycleBin/'+id]=null;up['auditLog/'+ref().push().key]={...auditActor(),action:'استعادة حركة من سلة المحذوفات',period:m,transactionId:x.originalId,recycleId:id};try{await ref().update(up);toast('تمت استعادة الحركة');render()}catch(e){toast('تعذرت الاستعادة')}}else toast('نوع العنصر غير مدعوم للاستعادة حالياً');
}
async function purgeRecycle(id){
 if(P.role!=='admin')return toast('للأدمن فقط');const x=D.recycleBin?.[id];if(!x)return;
 const reason=(prompt('سبب الحذف النهائي (إجباري، 10 أحرف على الأقل):')||'').trim();if(reason.length<10)return toast('اكتب سبباً واضحاً');
 const pw=prompt('كلمة مرور الأدمن للحذف النهائي:');if(!pw)return;
 try{if(!await verifyAdminPassword(pw))return toast('كلمة المرور غير صحيحة');if(!confirm('هذا حذف نهائي لا يمكن التراجع عنه. متابعة؟'))return;
  const up={};up['recycleBin/'+id]=null;up['auditLog/'+ref().push().key]={...auditActor(),action:'حذف نهائي من سلة المحذوفات',recycleId:id,period:x.originalPeriod||'',reason};await ref().update(up);toast('تم الحذف النهائي وتسجيله');render();
 }catch(e){toast('تعذر الحذف النهائي');console.error(e)}
}

async function reopenMonth(m){
  if(!canReopen())return toast('إعادة الفتح للأدمن فقط');
  const target=U.uid,months=D.months||{},mo=months[m];
  if(!mo||mo.status!=='closed')return toast('الشهر غير مغلق أو غير موجود');
  if(Object.entries(months).some(([k,v])=>k>m&&v.status==='closed'))return toast('أعد فتح أحدث شهر مغلق أولاً');
  const nx=nextYM(m),next=months[nx],targetData=D;
  if(next&&next.status==='closed')return toast('الشهر التالي مغلق؛ أعد فتحه أولاً');
  if(next&&Object.keys((targetData.tx||{})[nx]||{}).length)return toast('الشهر التالي يحتوي على حركات؛ لا يمكن حذفه أو تغيير افتتاحيته');
  if(next&&Object.values(next.opening||{}).some(v=>Math.abs(Number(v)||0)>0.005))return toast('الشهر التالي يحتوي على أرصدة افتتاحية؛ لن نحذفه حتى لا نفقد بياناته');
  const why=(prompt('سبب إعادة فتح '+m+' (إجباري)')||'').trim();
  if(why.length<3)return toast('لا بد من كتابة سبب واضح (3 أحرف على الأقل)');
  if(!confirm('سيُعاد فتح '+m+'، وسيتم إلغاء تسويات الإقفال المرتبطة به فقط، وحذف الشهر التالي إذا كان فارغاً. هل تريد المتابعة؟'))return;
  const base='users/'+target+'/',up={},closing=mo.closing||{},txMonth=(targetData.tx||{})[m]||{};
  Object.entries(txMonth).forEach(([id,x])=>{
    if(x.closeAdjustment===true&&x.closeFor===m){up[base+'tx/'+m+'/'+id]=null;return;}
    const c=closing[x.wid];
    if(x.type==='variance'&&x.desc==='فروق أرصدة'&&c&&Math.abs((Number(x.amt)||0)-(Number(c.diff)||0))<0.005){up[base+'tx/'+m+'/'+id]=null;}
  });
  up[base+'months/'+m+'/status']='open';up[base+'months/'+m+'/closing']=null;up[base+'months/'+m+'/closedAt']=null;
  if(next)up[base+'months/'+nx]=null;
  up[base+'months/'+m+'/reopens/'+ref().push().key]={ts:Date.now(),by:P.name+(P.as?' (دعم)':''),reason:why};
  try{
    await W(Object.fromEntries(Object.entries(up).map(([k,v])=>[k.slice(base.length),v])));
    if(target===U.uid){ym=m;go('home')}else{loadPeriods()}
    toast('تمت إعادة فتح '+m+' مع الحفاظ على الحركات غير المرتبطة بالإقفال');
  }catch(err){toast('تعذر إعادة فتح الشهر؛ لم يتم تأكيد العملية');console.error(err)}
}
function supportHTML(){
  if(P.role==='admin'){
    const L=Object.entries(SR).sort((a,b)=>b[1].ts-a[1].ts);
    return `<div class="box"><h3>طلبات دعم المستخدمين</h3><div class="tw"><table><tr><th>المستخدم</th><th>التاريخ</th><th>الرسالة</th><th>الحالة</th><th></th></tr>
    ${L.map(([k,r])=>`<tr><td>${esc(r.name)} <small style="color:var(--mut)">${esc(k)}</small></td><td>${dts(r.ts)}</td><td style="white-space:normal">${esc(r.msg)}</td>
    <td><span class="pill ${r.status==='open'?'expense':r.status==='active'?'transfer':'income'}">${ST[r.status]||''}</span></td>
    <td><button class="pri" onclick="enterSupport('${k}')">الدخول لحسابه</button> <button onclick="doneSupport('${k}')">تم الحل</button></td></tr>`).join('')||'<tr><td colspan="5" style="color:var(--mut)">لا توجد طلبات دعم.</td></tr>'}</table></div>
    <p style="color:var(--mut);font-size:13px">«الدخول لحسابه» يفتح بيانات المستخدم داخل حسابك لتعدّل أي شيء، ثم «إنهاء الدعم» يرجّعك لحسابك.</p></div>`;
  }
  const r=SR[U.uid];
  return `<div class="box"><h3>طلب دعم من الأدمن</h3>
  ${r?`<p>آخر طلب: <span class="pill ${r.status==='open'?'expense':r.status==='active'?'transfer':'income'}">${ST[r.status]||''}</span> — ${dts(r.ts)}<br><span style="color:var(--mut)">${esc(r.msg)}</span></p>`:''}
  <div class="grid"><div style="grid-column:1/-1"><label>اشرح المشكلة (مثلاً: أريد إعادة فتح شهر كذا لأن…)</label><input id="sm2"></div>
  <button class="pri" onclick="sendSupport()">إرسال الطلب</button></div></div>`;
}
async function sendSupport(){if(!navigator.onLine)return toast(NEEDNET);
  const m=$('sm2').value.trim();
  if(m.length<3)return toast('اكتب وصف المشكلة');
  if((SR[U.uid]||{}).status==='active')return toast('هناك جلسة دعم نشطة حالياً');
  await db.ref('support_requests/'+U.uid).set({ts:Date.now(),name:P.name,msg:m,status:'open'});toast('تم إرسال الطلب للأدمن');
}
async function enterSupport(t){if(!navigator.onLine)return toast(NEEDNET);
  if(P.role!=='admin')return;
  await db.ref('support_requests/'+t).update({status:'active'});
  start(P.key,P,t);
}
async function endSupport(){if(!navigator.onLine)return toast(NEEDNET);
  await db.ref('support_requests/'+U.uid).update({status:'done'});
  start(P.key,P);
}
async function doneSupport(k){if(!navigator.onLine)return toast(NEEDNET);await db.ref('support_requests/'+k).update({status:'done'})}
/* ---------- واجهة الحركات: بطاقات بصف واحد + دفتر مختصر قابل للتوسيع ---------- */
let showAllTx=false;
const fcard=n=>Number(n||0).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2});
const tmShort=ts=>{const d=new Date(ts),t=d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});
  return d.toDateString()===new Date().toDateString()?t:d.toLocaleDateString('ar-EG',{day:'numeric',month:'short'})+' · '+t};
function chartsHTML(){return `<details class="chd" ${innerWidth>760?'open':''} ontoggle="if(this.open)drawCharts()"><summary>الرسوم البيانية</summary><div class="charts">
 <div class="chb w2"><h4>الدخل والمصروف اليومي مع الرصيد التراكمي<small>مرّر على الأعمدة لعرض التفاصيل</small></h4><div class="cv"><canvas id="c1"></canvas></div></div>
 <div class="pair"><div class="chb"><h4>توزيع المصروفات<small>اضغط على بند لتصفية الدفتر</small></h4><div class="cv"><canvas id="c2"></canvas></div></div>
 <div class="chb"><h4>المخصصات: الحصة والمصروف<small>أزرق = حصة · أحمر = مصروف</small></h4><div class="cv"><canvas id="c4"></canvas></div></div></div>
 <div class="chb w2"><h4>أرصدة المحافظ والمديونيات<small>اضغط على حساب للتصفية</small></h4><div class="cv"><canvas id="c3"></canvas></div></div></div></details>`}
function salToggle(){
  const on=$('ft')?.value==='income'&&$('fsal')?.checked,bx=$('fsplit');if(!bx)return;bx.style.display=on?'':'none';
  if(!on)return;let sum=0;allocCats(D,ym).forEach(c=>sum+=parseFloat($('fs_'+c.id)?.value)||0);
  const d=Math.round(((parseFloat($('fa').value)||0)-sum)*100)/100,h=$('fsplh');
  h.className='hint'+(Math.abs(d)>0.005?' bad':'');h.textContent=Math.abs(d)<0.005?'مجموع الحصص مطابق للراتب':'مجموع الحصص '+fm(sum)+' — الفرق '+fm(Math.abs(d))+(d>0?' (ناقص)':' (زائد)');
}
function allocHTML(L){
  const B=allocBalances(L,{}),cs=allocCats(D,ym);cs.forEach(c=>{if(!B[c.id])B[c.id]={prev:0,share:0,spent:0,bal:0}});const ids=Object.keys(B);if(!ids.length)return '';
  const nm=id=>esc(D.months?.[ym]?.cats?.[id]?.name||'مخصص محذوف'),neg=ids.filter(i=>B[i].bal<-0.005).length;
  return `<div class="sum-title" style="font-size:12.5px">المخصصات — مؤشرات${neg?` · <span class="neg">${neg} بعجز</span>`:''}</div><div class="sum-grid mini">${ids.map(i=>`<div class="sr"><span class="sl">${nm(i)}</span><b class="sv ${cl(B[i].bal)}">${fcard(B[i].bal)}</b></div>`).join('')}</div>`;
}
function homeHTML(){
  const R=calc(ym),o=canEditPeriod(ym),L=txs(ym),ws=wallets();
  let inc=0,exp=0,tot=0,cashTot=0;
  let dpay=0;L.forEach(t=>{if(t.type==='income')inc+=+t.amt;if(t.type==='expense')exp+=+t.amt;if(isDebtPay(t))dpay+=+t.amt});
  Object.values(R).forEach(r=>{tot+=r.kind==='debt'?-r.book:r.book;if(r.kind!=='debt')cashTot+=r.book});
  const [y,mm]=ym.split('-').map(Number),dim=new Date(y,mm,0).getDate(),now=new Date();
  let left=dim; if(now.getFullYear()===y&&now.getMonth()+1===mm)left=dim-now.getDate()+1;
  const avg=o&&left>0?cashTot/left:null;
  const K=Math.max(5,Object.values(R).filter(r=>r.active||r.book).length);
  const debtTot=Object.values(R).reduce((q,r)=>q+(r.kind==='debt'?r.book:0),0);
  const row=(label,val,cls='',extra='')=>`<div class="sr ${extra}"><span class="sl">${label}</span><b class="sv ${cls}">${val}</b></div>`;
  const walletRows=Object.entries(R).filter(([,r])=>r.active||r.book).map(([,r])=>row((r.kind==='debt'?'دين مستحق عليك: ':'')+esc(r.name),fcard(r.book),r.kind==='debt'?'neg':cl(r.book),'wr')).join('');
  const cards=`<div class="sumcard">
   <div class="sum-hero"><span>إجمالي الأرصدة النقدية المتاحة</span><b>${fcard(cashTot)}</b></div>
   <div class="sum-grid">
    ${row('إجمالي الديون المستحقة عليك',fcard(debtTot),'neg')}
    ${row('صافي المركز المالي (النقدية − الديون)',fcard(tot),cl(tot))}
    ${row('دخل الشهر',fcard(inc),'pos')}
    ${row('المصروفات',fcard(exp),'neg')}
     ${dpay?row('سداد ديون (تحويل لمديونية)',fcard(dpay),'neg'):''}
    ${row('الصافي',fcard(inc-exp),cl(inc-exp))}
    ${row('الصرف اليومي المتبقي',avg===null?'—':fcard(avg))}
   </div>
   ${allocHTML(L)}
   <div class="sum-title">أرصدة المحافظ والمديونيات</div>
   <div class="sum-grid">${walletRows||'<div class="sr"><span class="sl">لا توجد محافظ</span></div>'}</div>
  </div>`;
  const e=editId?L.find(t=>t.id===editId):null, act=ws.filter(w=>w.active!==false);
  const dv=e?new Date(e.ts-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,16):new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,16);
  const wo=(sel,allowDebt=true,exclude='')=>act.filter(w=>(allowDebt||w.kind!=='debt')&&w.id!==exclude).map(w=>`<option value="${w.id}" ${sel===w.id?'selected':''}>${esc(w.name)}${w.kind==='debt'?' — مديونية':''}</option>`).join('');
  const initialType=e?.type||'income',initialSourceDebt=!!(e&&D.wallets?.[e.wid]?.kind==='debt');
  const form=o?`<div class="box"><h3>${e?'تعديل حركة':'حركة جديدة'}</h3><div class="grid">
   <div><label>التاريخ والوقت</label><input type="datetime-local" id="fd" value="${dv}"></div>
   <div><label>النوع</label><select id="ft" onchange="txTypeChanged()">
     ${['income','expense','transfer'].map(k=>`<option value="${k}" ${initialType===k?'selected':''}>${TYPES[k]}</option>`).join('')}</select></div>
   <div><label id="fwl">${initialType==='transfer'?'الحساب / من':'المحفظة النقدية'}</label><select id="fw" onchange="updateTransferOptions();fhint()">${wo(e&&e.wid,initialType==='transfer')}</select></div>
   <div id="tow" style="display:${initialType==='transfer'?'':'none'}"><label>إلى حساب</label><select id="fto" onchange="catToggle();fhint()">${initialType==='transfer'?wo(e&&e.to,!initialSourceDebt,e&&e.wid):''}</select></div>
   <div><label>المبلغ</label><input type="number" id="fa" min="0" step="0.01" inputmode="decimal" oninput="fhint()" value="${e?e.amt:''}"></div>
   <div style="grid-column:1/-1"><label>البند / السبب</label><input id="fx" value="${esc(e?e.desc:'')}"></div>
   <div id="fsalw" style="display:${initialType==='income'?'':'none'}"><label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="fsal" style="width:20px;height:20px" ${e&&e.salary?'checked':''} onchange="salToggle()"><span>قيد «نزول المرتب» — أدخل حصص المخصصات</span></label></div>
   <div id="fsplit" style="grid-column:1/-1;display:${e&&e.salary?'':'none'}"><div class="grid">${allocCats(D,ym).map(c=>`<div><label>${esc(c.name)}</label><input type="number" min="0" step="0.01" inputmode="decimal" id="fs_${c.id}" value="${e&&e.split&&e.split[c.id]||''}" oninput="salToggle()"></div>`).join('')||'<div style="color:var(--mut)">لا مخصصات لهذا الشهر؛ أضفها من الإعدادات.</div>'}</div><div id="fsplh" class="hint"></div></div>
   <div id="fcatw" style="display:${(initialType==='expense'||isDebtPay(e))?'':'none'}"><label>المخصص (اختياري)</label><select id="fcat"><option value="">— بدون مخصص —</option>${allocCats(D,ym).map(c=>`<option value="${c.id}" ${e&&e.cat===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
   <div id="fav" class="hint"></div><button class="pri" onclick="saveTx()">${e?'حفظ التعديل':'إضافة'}</button>${e?'<button onclick="go(\'journal\')">إلغاء</button>':''}</div></div>`:'';
  const qn=normTxt(F.q);
  const all=L.filter(t=>(!F.w||t.wid===F.w||t.to===F.w)&&(!F.t||t.type===F.t||(F.t==='expense'&&isDebtPay(t)))&&(!qn||normTxt(t.desc).includes(qn))).reverse();
  const rows=showAllTx?all:all.slice(0,15);
  const nm=id=>esc((D.wallets||{})[id]?.name||'—');
  const filt=`<div class="grid" style="margin-bottom:10px">
   <select onchange="F.w=this.value;render()"><option value="">كل المحافظ</option>${ws.map(w=>`<option value="${w.id}" ${F.w===w.id?'selected':''}>${esc(w.name)}</option>`).join('')}</select>
   <select onchange="F.t=this.value;render()"><option value="">كل الأنواع</option>${Object.entries(TYPES).map(([k,v])=>`<option value="${k}" ${F.t===k?'selected':''}>${v}</option>`).join('')}</select>
   <input placeholder="بحث في الوصف" value="${esc(F.q)}" onchange="F.q=this.value;render()"><button onclick="F={w:'',t:'',q:''};showAllTx=false;render()">مسح الفلاتر</button></div>`;
  const list=rows.map(t=>{const dpay=isDebtPay(t),c=t.type==='income'?'pos':(t.type==='expense'||dpay)?'neg':t.type==='variance'?cl(t.amt):'',sg=t.type==='income'?'+':(t.type==='expense'||dpay)?'−':'';
    return `<details class="lr"><summary><span class="pill ${dpay?'expense':t.type}">${dpay?'سداد دين':TYPES[t.type]}</span><b class="amt ${c}">${sg}${fm(t.amt)}</b><span class="tm">${tmShort(t.ts)}</span></summary>
    <div class="ld"><div><small>المحفظة</small>${nm(t.wid)}${t.type==='transfer'?' ← '+nm(t.to):''}</div>
    <div><small>التاريخ والوقت</small>${new Date(t.ts).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'})}</div>
    ${t.cat?`<div><small>المخصص</small>${esc(D.months?.[ym]?.cats?.[t.cat]?.name||'مخصص محذوف')}</div>`:''}
    <div class="full"><small>البند / السبب</small>${esc(t.desc)||'—'}</div>
    ${o&&t.type!=='variance'?`<div class="full act"><button onclick="editId='${t.id}';view='journal';render();scrollTo(0,0)">تعديل</button><button class="dng" onclick="delTx('${t.id}')">حذف</button></div>`:''}</div></details>`}).join('')
    ||'<div class="empty" style="height:auto;padding:18px">لا توجد حركات مطابقة. أضف أول حركة من النموذج أعلاه.</div>';
  const more=all.length>rows.length?`<button class="more" onclick="showAllTx=true;render()">عرض المزيد (${all.length-rows.length})</button>`:'';
  const LED=`<div class="box" id="led"><h3>دفتر اليومية <small style="color:var(--mut);font-weight:500;font-size:12px">— اضغط على أي حركة لعرض تفاصيلها</small></h3>${filt}${list}${more}</div>`;
  if(view==='journal')return form+LED;
  return cards+chartsHTML();
}

if('serviceWorker' in navigator&&/^https?:/.test(location.protocol))navigator.serviceWorker.register('./sw.js').catch(()=>{});
init();
