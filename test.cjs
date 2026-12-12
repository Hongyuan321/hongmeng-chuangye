const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test')
const html=fs.readFileSync(__dirname+'/index.html','utf8')
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
const ctx={}
vm.runInNewContext(scripts[0],ctx)
const d={n:30,budget:1000,retail:1200,cost:650,fee:2400,target:7500,capacity:60,shop:'茶铺',item:'绿茶',pickup:'北门'}
const calc=patch=>ctx.calculate({...d,...patch})
test('30 cups and threshold',()=>{
 const r=calc()
 assert.equal(r.min,29)
 assert.equal(r.balance(30),8100)
 assert.equal(r.floor(30),980)
 assert.equal(calc({n:29}).ok,true)
 assert.equal(calc({n:28}).ok,false)
})
test('no public quote when blocked',()=>{
 for(const p of [{n:61},{cost:1000},{cost:1100},{capacity:20},{n:28}])
 assert.equal(ctx.message({...d,...p},calc(p)),'')
})
test('public content allowlist',()=>assert.equal(ctx.message(d,calc()),'茶铺 · 团单报价\n绿茶 × 30 杯\n含配送 ¥10.00 / 杯，合计 ¥300.00\n比日常单价合计少 ¥60.00\n北门\n数量变化请重新确认价格，门店确认后生效。'))
test('retail cap and zero margin',()=>{
 assert.equal(calc({budget:2000}).limit,1200)
 assert.equal(calc({cost:1000,target:0,fee:0}).min,1)
})
test('invalid prices and quantities',()=>{
 for(const v of ['','-1','2.222','1e4','Infinity'])assert.ok(Number.isNaN(ctx.parseNumber(v,false)))
 assert.ok(Number.isNaN(ctx.parseNumber('1.5',true)))
 assert.equal(ctx.parseNumber('1.15',false),115)
})
test('threshold vs exhaustive search',()=>{
 for(let cost=0;cost<=1100;cost+=11)for(let fee=0;fee<9000;fee+=133){
 const r=calc({cost,fee})
 const first=Array.from({length:60},(_,i)=>i+1).find(q=>q*(1000-cost)-fee>=7500)
 assert.equal(r.min<=60?r.min:undefined,first)
 }
})
test('interface recalculates and blocks stale quotes',()=>{
 const node=()=>({append(){},insertRow(){return {style:{},insertCell:node}},get value(){return this.v||''},set value(v){this.v=String(v)}})
 const nodes={}
 const document={getElementById:k=>nodes[k]??=node(),createElement:()=>{const e=node();Object.defineProperty(e,'id',{set(k){nodes[k]=e}});return e}}
 const data=new Map()
 const localStorage={setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),getItem:k=>data.get(k)}
 vm.runInNewContext(scripts.join('\n'),{document,localStorage})
 assert.match(nodes.quote.value,/300.00/)
 nodes.save.onclick()
 assert.equal(data.size,1)
 nodes.n.value='28';nodes.n.oninput()
 assert.equal(nodes.copy.disabled,true)
 assert.equal(nodes.quote.value,'')
 nodes.clear.onclick()
 assert.equal(data.size,0)
})
test('maximize participation, then minimize price',()=>{
 const p=ctx.plan('8 10\n10 20\n12 10',d)
 assert.equal(p.best.n,30)
 assert.equal(p.best.price,980)
 assert.throws(()=>ctx.plan('8 小王',d))
 assert.equal(ctx.plan('10 30',{...d,capacity:29}).best,undefined)
})
test('compare cohorts against every cent price',()=>{
 for(let i=1;i<=80;i++){
 const caps=[400+i*5,700+i,1000+i*3,1400]
 const model={...d,target:i*50,capacity:10+i%34}
 let expected
 for(let price=1;price<=model.retail;price++){
   const n=10*caps.filter(x=>x>=price).length
   if(n<=model.capacity&&n*(price-model.cost)>=model.fee+model.target){expected={n,price};break}
 }
 const got=ctx.plan(caps.map(x=>(x/100).toFixed(2)+' 10').join('\n'),model).best
 assert.equal(got?.n,expected?.n)
 assert.equal(got?.price,expected?.price)
 }
})
