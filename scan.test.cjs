const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const B=require('./batch-core')
const {privateIP,createServer}=require('./lan.cjs')
const Q=require('./qr').QrCode
const base='https://example.org/shop/scan.html'
const order={title:'周五 · 球队 🏀',pickup:'东门 16:00',capacity:'45',goal:'0',fee:'0',
 items:[{id:'A',name:'茉莉奶茶',price:'10',cost:'6.56',stock:'20'},{id:'B',name:'柠檬茶',price:'9',cost:'4',stock:'15'}],
 text:'PRIVATE A2',strict:true}
const read=name=>fs.readFileSync(__dirname+'/'+name,'utf8').replace(/\r\n/g,'\n')
function start(hash){
 class Element {
   constructor(){this.children=[];this.value='';this.textContent=''}
   append(...args){this.children.push(...args)}
   replaceChildren(...args){this.children=args}
   setAttribute(k,v){this[k]=v}
   set id(k){ids[k]=this}
 }
 const html=read('scan.html'),ids={}
 for(const [,name] of html.matchAll(/\sid="(\w+)"/g))ids[name]=new Element()
 const document={getElementById:id=>ids[id],createElement:()=>new Element()}
 const location={hash},window={addEventListener(k,f){this[k]=f}}
 vm.runInNewContext(html.match(/<script>([\s\S]+?)<\/script>/)[1],{document,location,window,TextDecoder,atob})
 return {ids,change:s=>{location.hash=s;window.hashchange()}}
}
test('a QR carries public terms only, including Chinese and emoji',()=>{
 const url=B.scanLink(order,base),hash=new URL(url).hash
 const data=B.decodeScan(hash)
 assert.equal(data.title,order.title)
 assert.equal(data.version,B.revision(order))
 assert.deepEqual(data.products[0],{id:'A',name:'茉莉奶茶',price:1000})
 assert.doesNotMatch(Buffer.from(hash.slice(5),'base64url').toString(),/PRIVATE|6\.56|stock|goal|capacity|cost|fee/)
 assert.equal(B.scanLink({...order,fee:'50',items:order.items.map(i=>({...i,cost:'5'}))},base),url)
 assert.ok(Q.encodeText(url,Q.Ecc.MEDIUM).size>20)
})
test('scan page creates a valid order, recalculates and rejects old price',()=>{
 const {ids,change}=start(new URL(B.scanLink(order,base)).hash)
 assert.equal(ids.shop.hidden,false)
 const plus=ids.items.children[0].children[1].children[2]
 plus.onclick();plus.onclick()
 ids.qtyB.value='1'
 ids.code.value='K07'
 ids.code.oninput()
 assert.equal(ids.total.textContent,'3 杯 · ¥29.00')
 const text=ids.line.value
 const r=B.analyze({...order,text})
 assert.equal(r.ok,true)
 assert.equal(r.sales,2900)
 assert.equal(B.analyze({...order,text,items:order.items.map(i=>({...i,price:'11'}))}).ok,false)
 change('#cb1.bad')
 assert.equal(ids.shop.hidden,true)
 assert.equal(ids.copy.disabled,true)
 assert.equal(ids.line.value,'')
})
test('malformed addresses or item data are rejected',()=>{
 for(const value of ['','file:///scan.html','http://example.org/scan.html','https://me@example.org/scan.html','https://example.org/scan.html#x','https://example.org/scan.html?x=1','https://localhost/scan.html','http://127.0.0.1:1234/scan.html'])
   assert.throws(()=>B.scanLink(order,value))
 assert.ok(B.scanLink(order,'http://192.168.2.30:4178/scan.html').includes('#cb1.'))
 const pack=x=>'#cb1.'+Buffer.from(JSON.stringify(x)).toString('base64url')
 for(const row of [[['A','tea',-1]],[['X','tea',100]],[['A','tea',10],['A','tea',50]],[]])
   assert.throws(()=>B.decodeScan(pack(['ABCDEF12','t','p',row])))
})
test('scanner file is current and independent from merchant runtime',()=>{
 const expected=read('scan-template.html').replace('/* ORDER_FUNCTIONS */',()=>[B.decodeScan,B.orderForm].map(f=>f.toString()).join('\n'))
 assert.equal(read('scan.html'),expected.replace(/\r\n/g,'\n'))
 assert.doesNotMatch(read('scan.html'),/localStorage|batch-core|batch-ui|<script src|fetch\(/)
})
test('LAN helper restricts network selection and serves only one read-only page',async t=>{
 for(const ip of ['0.0.0.0','127.0.0.1','8.8.8.8','172.32.1.1','10.1.2.999'])assert.equal(privateIP(ip),false)
 for(const ip of ['10.1.2.3','172.16.1.1','192.168.1.2'])assert.equal(privateIP(ip),true)
 const srv=createServer()
 await new Promise((resolve,reject)=>srv.once('error',reject).listen(0,'127.0.0.1',resolve))
 t.after(()=>srv.close())
 const root='http://127.0.0.1:'+srv.address().port
 const res=await fetch(root+'/scan.html#demo')
 assert.equal(res.status,200)
 assert.equal((await res.text()).replace(/\r\n/g,'\n'),read('scan.html'))
 for(const p of ['/','/coubei.html','/batch.html','/scan.html?x','/pilot.csv','/batch-core.js'])
   assert.equal((await fetch(root+p)).status,404)
 assert.equal((await fetch(root+'/scan.html',{method:'POST'})).status,405)
})
