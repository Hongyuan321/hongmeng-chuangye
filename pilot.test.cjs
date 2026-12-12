const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const read=f=>fs.readFileSync(__dirname+'/'+f,'utf8').trim().replace(/\r\n/g,'\n')
const html=read('pilot.html')
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
const ctx={}
vm.runInNewContext(scripts[0],ctx)
const sample=read('pilot.example.csv')
const summary=ctx.summarize
test('all four sales visits count toward pilot cost',()=>{
 const s=summary(sample)
 assert.equal(s.paid,1)
 assert.equal(s.offered,3)
 assert.equal(s.visits,4)
 assert.equal(s.spend,1800)
 assert.equal(s.cash,3100)
 assert.equal(s.minutes,240)
 assert.equal(s.net,-4900)
 assert.equal(s.breakEven,9800)
 assert.equal(s.median,120)
 assert.equal(s.repeat,1)
})
test('CSV, quoted comments and copied TSV roundtrip',()=>{
 for(const s of [sample.replaceAll(',','\t'),'\uFEFF'+sample.replaceAll('\n','\r\n'),sample.replace('模拟成交','"备注,\n""报价"""')]){
   assert.equal(summary(s).minutes,240)
 }
})
test('unobserved reuse differs from zero',()=>{
 assert.equal(summary(sample.replace(',1,模拟成交',',,模拟成交')).followed,0)
 const s=summary(sample.replace(',1,模拟成交',',0,模拟成交'))
 assert.equal(s.followed,1)
 assert.equal(s.repeat,0)
})
test('exclude missing and inaccurate timing pairs',()=>{
 const s=summary(sample.replace('130,0','130,-1').replace('140,0','140,'))
 assert.equal(s.errors,1)
 assert.equal(s.missing,1)
 assert.equal(s.median,-25)
})
test('no duplicate shops and no invalid monetary data',()=>{
 for(const s of [sample.replace('S02','s01'),sample.replace('49,49','49,-1'),sample.replace('250,130',',130'),sample.replace('90,6',',6'),sample.replace('S03',''),sample+'"',read('pilot.csv')]){
   assert.throws(()=>summary(s))
 }
})
test('no sales never gives a fabricated breakeven and development counts',()=>{
 const s=summary(sample.replace('49,49','49,0'),'20','60','7')
 assert.equal(s.breakEven,null)
 assert.equal(s.net,-12500)
})
test('simulated view clears old totals when input becomes invalid',()=>{
 const elements={}
 const node=()=>({append(){},replaceChildren(){}})
 const document={createElement:node,getElementById:id=>elements[id]??=node()}
 for(const [k,v] of Object.entries({hour:'20',fixed:'0',dev:'0'}))document.getElementById(k).value=v
 vm.runInNewContext(scripts.join('\n'),{document})
 assert.equal(elements.data.value,sample)
 assert.equal(elements.balance.textContent,'−¥49.00')
 elements.data.value='broken'
 elements.data.oninput()
 assert.equal(elements.result.hidden,true)
})
