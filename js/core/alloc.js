/* نظام المخصصات: حسابات نقية بلا تبعيات. لا قيود يومية إضافية ولا حركات نقدية.
   الحصص تُخزَّن داخل قيد الراتب نفسه (tx.split) فيستحيل تكرارها، وتتبع القيد عند التعديل/الحذف/الاستعادة. */
function allocCats(D,m){return Object.entries((((D||{}).months||{})[m]||{}).cats||{}).map(([id,c])=>({id,...c})).sort((a,b)=>(a.order||0)-(b.order||0))}
function splitSum(split){return Math.round(Object.values(split||{}).reduce((q,v)=>q+(+v||0),0)*100)/100}
/* رصيد المخصص = الرصيد السابق (صفر لكل شهر جديد) + الحصة − المصروفات المرتبطة. لا خصم للعجز قبل التوزيع. */
function allocBalances(list,prev){
  const R={},g=id=>R[id]||(R[id]={prev:+(prev||{})[id]||0,share:0,spent:0,bal:0}),r2=v=>Math.round(v*100)/100;
  Object.keys(prev||{}).forEach(g);
  (list||[]).forEach(t=>{
    if(t.type==='income'&&t.salary&&t.split)Object.entries(t.split).forEach(([id,s])=>g(id).share+=+s||0);
    else if((t.type==='expense'||t.type==='transfer')&&t.cat)g(t.cat).spent+=+t.amt||0;
  });
  Object.values(R).forEach(r=>{r.share=r2(r.share);r.spent=r2(r.spent);r.bal=r2(r.prev+r.share-r.spent)});
  return R;
}
if(typeof module!=='undefined')module.exports={allocCats,splitSum,allocBalances};
