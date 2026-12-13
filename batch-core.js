'use strict'
// All calculations use integer cents. No dates, DOM or storage in this module.
const Batch = (() => {
  function check(ok, message) {
    if (!ok) throw new Error(message)
  }
  function cents(raw, field, positive = false) {
    const s = String(raw ?? '').trim()
    check(/^\d{1,5}(\.\d{1,2})?$/.test(s), field + '请输入 0 到 99999.99 元，最多两位小数')
    const [whole, part = ''] = s.split('.')
    const value = Number(whole) * 100 + Number(part.padEnd(2, '0'))
    check(!positive || value > 0, field + '须大于零')
    return value
  }
  function count(s, field, max = 9999) {
    check(/^\d{1,4}$/.test(String(s)) && +s > 0 && +s <= max, field + '须为 1 至 ' + max + ' 的整数')
    return +s
  }
  const cash = n => (n < 0 ? '−' : '') + '¥' + (Math.abs(n) / 100).toFixed(2)
  function plain(s, name, max) {
    check(typeof s === 'string' && s.trim() && s.length <= max && !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s), '请检查' + name)
    return s.trim()
  }
  function menu(items) {
    check(Array.isArray(items) && items.length && items.length <= 12, '保留 1 至 12 款饮品')
    const ids = new Set()
    return items.map(row => {
      const id = plain(row.id, '编号', 1)
      check(/^[A-L]$/.test(id) && !ids.has(id), '饮品编号重复或无效')
      ids.add(id)
      return {
        id, name: plain(row.name, id + ' 品名', 30),
        price: cents(row.price, id + ' 团价', true),
        cost: cents(row.cost, id + ' 成本'),
        stock: count(row.stock, id + ' 可做杯数')
      }
    })
  }

  // The menu is deliberately independent of any customer's order.
  function reusable(items) {
    check(Array.isArray(items) && items.length>=1 && items.length<=12, '请保留 1 至 12 款饮品')
    const rows=items.map(i=>{
      check(i && ['id','name','price','cost'].every(k=>typeof i[k]==='string'), '菜单字段缺失或格式不正确')
      return {id:i.id,name:i.name,price:i.price,cost:i.cost,stock:'1'}
    })
    return menu(rows).map(i=>({id:i.id,name:i.name,price:(i.price/100).toFixed(2),cost:(i.cost/100).toFixed(2)}))
  }
  function encodeMenu(items){
    return JSON.stringify({format:'coubei-menu-1',items:reusable(items)},null,2)
  }
  function decodeMenu(raw){
    check(typeof raw==='string'&&raw.length<=32768,'菜单文件过大')
    let d
    try{d=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('请使用凑杯导出的菜单 JSON 文件')}
    check(d?.format==='coubei-menu-1','不支持该菜单格式')
    return {items:reusable(d.items)}
  }

  // Non-secret change detector, not an authentication signature.
  function revision(input){
    const rows=menu(input.items).map(i=>[i.id,i.name,i.price]).sort((a,b)=>a[0].localeCompare(b[0]))
    const s=JSON.stringify([plain(input.title,'团单名称',40),plain(input.pickup,'交付说明',90),rows])
    let h=2166136261
    for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)
    return (h>>>0).toString(16).toUpperCase().padStart(8,'0')
  }

  // A line replaces the entire previous request for that code.
  // Never silently accept an incomplete paste, or merge two conflicting versions.
  function parse(text, items) {
    check(typeof text === 'string' && text.length <= 50000, '接龙最多 50000 字符')
    const latest = new Map(), errors = [], changes = []
    const known = new Set(items.map(i => i.id))
    const lines = text.split(/\r?\n/)
    check(lines.length <= 1000, '一次最多 1000 行')
    lines.forEach((raw, offset) => {
      const line = offset + 1
      const s = raw.normalize('NFKC').trim().replace(/^\d+[.、)]\s*/, '').toUpperCase()
      if (!s) return
      const [code, ...tokens] = s.split(/[\s,，、]+/)
      const fail = message => errors.push('第 ' + line + ' 行 · ' + message)
      if (!/^[A-Z0-9_-]{1,12}$/.test(code) || !/^[A-Z0-9]/.test(code) || /\d{7}/.test(code))
        return fail('请用简短取杯码，勿填姓名或电话')
      let stamp=null
      if(tokens.at(-1)?.startsWith('#')){
        const match=/^#([A-F0-9]{8}):(\d{1,10}\.\d{2})$/.exec(tokens.pop())
        if(!match)return fail('版本与金额格式不全，请重新复制整行')
        stamp={version:match[1],amount:Math.round(Number(match[2])*100)}
      }
      if (!tokens.length) return fail('取杯码后缺少品项或“取消”')
      const cancelled = tokens.length === 1 && tokens[0] === '取消'
      const picks = {}
      if (!cancelled) {
        for (const token of tokens) {
          const m = /^([A-L])(?:[X*×]?([1-9]\d{0,2}))?$/.exec(token)
          if (!m || !known.has(m[1])) return fail('品项无效，请按 A2 B1 格式填写并核对菜单')
          if (picks[m[1]]) return fail('同款请合并数量，例如 A2')
          picks[m[1]] = Number(m[2] || 1)
        }
      }
      const prev = latest.get(code)
      if (cancelled && !prev) return fail('找不到这个取杯码的原单')
      if (prev) changes.push({code, from: prev.line, to: line, cancelled})
      latest.set(code, {code, line, picks, cancelled, stamp})
    })
    return {orders: [...latest.values()].filter(o => !o.cancelled), errors, changes}
  }

  function analyze(input) {
    const title = plain(input.title, '团单名称', 40)
    const pickup = plain(input.pickup, '交付说明', 90)
    const items = menu(input.items)
    const capacity = count(input.capacity, '本时段产能')
    const fee = cents(input.fee, '整单费用'), goal = cents(input.goal, '目标结余')
    const parsed = parse(input.text, items)
    if (parsed.errors.length) return {...parsed, ok: false, invalid: true}
    if (!parsed.orders.length) return {...parsed, ok:false, invalid:true, errors:['暂无有效订单，请粘贴接龙。']}
    const version=revision(input)
    const manual=[]
    for(const o of parsed.orders){
      if(!o.stamp){ manual.push(o.code); continue }
      const amount=items.reduce((sum,i)=>sum+(o.picks[i.id]||0)*i.price,0)
      const tag='第 '+o.line+' 行 '+o.code+' · '
      if(o.stamp.version!==version)parsed.errors.push(tag+'点单页版本不同，请用当前点单页重新确认')
      else if(o.stamp.amount!==amount)parsed.errors.push(tag+'顾客金额 '+cash(o.stamp.amount)+' 与当前合计 '+cash(amount)+' 不符，请核对数量')
    }
    if(parsed.errors.length)return {...parsed, ok:false,invalid:true}
    let sales = 0, units = 0, costs = 0
    const issues = []
    if(manual.length && input.strict===true)issues.push('以下取杯码缺少版本和金额，请用当前点单页重发：'+manual.slice(0,8).join('、')+(manual.length>8?' 等':''))

    const rows = items.map(item => {
      const qty = parsed.orders.reduce((sum, o) => sum + (o.picks[item.id] || 0), 0)
      if (qty > item.stock) issues.push(item.id + ' 缺 ' + (qty - item.stock) + ' 杯')
      sales += qty * item.price
      units += qty
      costs += qty * item.cost
      return {...item, qty, subtotal: qty * item.price}
    })
    const balance = sales - costs - fee
    if (units > capacity) issues.push('超出产能 ' + (units - capacity) + ' 杯')
    if (balance < goal) issues.push('离目标还差 ' + cash(goal - balance))
    if (parsed.changes.length && input.reviewed !== true) issues.push('请复核重复取杯码')
    const orders = parsed.orders.map(order => {
      let total = 0, margin = 0, quantity = 0
      const parts = []
      for (const item of items) {
        const n = order.picks[item.id]
        if (!n) continue
        total += n * item.price
        margin += n * (item.price - item.cost)
        quantity += n
        parts.push(item.id + '×' + n)
      }
      return {...order, total, margin, quantity, parts:parts.join(' ')}
    })
    // Rank whole reservations, not individual cups, by lost contribution.
    const exposed = orders.slice().sort((a,b) => b.margin - a.margin)
    let reserve = balance - goal, tolerance = 0
    for (const o of exposed) {
      if (reserve < o.margin || reserve < 0 || tolerance === orders.length - 1) break
      reserve -= o.margin
      tolerance++
    }
    return {...parsed, orders, version, manual, title, pickup, rows, sales, costs, fee, goal, balance, units, issues,
      tolerance, worst: exposed[0], ok: !issues.length}
  }
  // For a given uniform discount, the worst case removes the k largest
  // positive contributions. The ranking can change as the discount changes.
  function stress(r, k, discount = 0) {
    check(!r.invalid && r.orders?.length, '请先核对接龙')
    check(Number.isInteger(k) && k>=0 && k<r.orders.length,'须保留至少一单')
    check(Number.isSafeInteger(discount) && discount>=0 &&
      r.rows.every(i => !i.qty || discount < i.price), '折后每杯需至少一分钱')
    const ranking = r.orders.map(o=>({code:o.code, quantity:o.quantity, lost:o.margin-o.quantity*discount}))
      .filter(o=>o.lost>0).sort((a,b)=>b.lost-a.lost).slice(0,k)
    const before = r.balance - discount*r.units
    const after = ranking.reduce((v,o)=>v-o.lost,before)
    return {before, after, discount, ranking, safe:after>=r.goal}
  }
  function maxDiscount(r,k) {
    check(r.ok, '当前订单未达标')
    const baseline = stress(r,k)
    if(!baseline.safe) return null
    let low=0, high=Math.min(...r.rows.filter(i=>i.qty).map(i=>i.price))-1
    // Every possible retained set has a positive cup count, so the
    // minimum retained contribution is monotone in the discount.
    while(low<high) {
      const mid=Math.ceil((low+high)/2)
      if(stress(r,k,mid).safe) low=mid
      else high=mid-1
    }
    return stress(r,k,low)
  }
  function compareOffer(r,k,total) {
    check(r.ok,'请先完成核对')
    const budget=cents(total,'其他方案的实付总额',true)
    const gap=r.sales-budget
    const needed=Math.max(0,Math.ceil(gap/r.units))
    const best=maxDiscount(r,k)
    const possible=!!best && needed<=best.discount
    return {gap,needed,possible,price:r.sales-r.units*needed,
      minTotal:best?r.sales-r.units*best.discount:null,
      outcome:possible?stress(r,k,needed):null}
  }
  // Executed only in the standalone customer page, with no shop state.
  function orderForm(products,version) {
    const byId=id=>document.getElementById(id)
    const out=byId('line'), btn=byId('copy'), note=byId('note')
    const inputs=products.map(p=>byId('qty'+p.id))
    function update(){
      out.value=''
      btn.disabled=true
      note.textContent=''
      byId('total').textContent='—'
      const picks=[]
      let sum=0,units=0
      for(const [i,p] of products.entries()){
        const raw=inputs[i].value.trim().normalize('NFKC')
        if(!/^\d{1,3}$/.test(raw||'0')){
          note.textContent=p.id+' 的杯数请填 0 到 999 的整数'
          return
        }
        const n=Number(raw)
        if(n>0){
          picks.push(p.id+n)
          sum+=p.price*n
          units+=n
        }
      }
      byId('total').textContent=units+' 杯 · ¥'+(sum/100).toFixed(2)
      const code=byId('code').value.trim().normalize('NFKC').toUpperCase()
      if(!/^[A-Z0-9][A-Z0-9_-]{0,11}$/.test(code)||/\d{7}/.test(code)){
        note.textContent='请用组织者分配的短码，例如 K07，勿填手机号。'
        return
      }
      if(!units){note.textContent='请至少选择一杯。';return}
      out.value=code+' '+picks.join(' ')+' #'+version+':'+(sum/100).toFixed(2)
      btn.disabled=false
    }
    byId('code').oninput=update
    for(const input of inputs)input.oninput=update
    btn.onclick=async()=>{
      const line=out.value
      if(!line)return
      try{
        await navigator.clipboard.writeText(line)
        if(line===out.value)note.textContent='已复制，请粘贴到接龙群。'
      }catch{
        out.select()
        note.textContent='请长按或按 Ctrl+C 复制。'
      }
    }
    update()
  }

  // Only fields intended for customers are serialized. No server-side menu state.
  function scanLink(input,rawBase){
    let base
    try{base=new URL(rawBase)}catch{throw Error('请先填入已部署的扫码页地址')}
    const lan=/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(base.hostname)&&/^\d+\.\d+\.\d+\.\d+$/.test(base.hostname)
    check((base.protocol==='https:'||(lan&&base.protocol==='http:'))&&
      !base.username&&!base.password&&!base.search&&!base.hash&&base.pathname.endsWith('/scan.html')&&
      !['localhost','[::1]','0.0.0.0'].includes(base.hostname)&&!base.hostname.startsWith('127.'),
      '请使用以 /scan.html 结尾的 HTTPS 地址或局域网 IP 地址，不带参数')
    const payload=[revision(input),input.title.trim(),input.pickup.trim(),menu(input.items).map(i=>[i.id,i.name,i.price])]
    const bytes=new TextEncoder().encode(JSON.stringify(payload))
    const token=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
    const link=base.href+'#cb1.'+token
    check(link.length<=2000,'菜单太长，请缩短品名、说明或网址后再试')
    return link
  }
  function decodeScan(hash){
    if(hash.length>2000||!/^#cb1\.[\w-]+$/.test(hash))throw Error('菜单链接不完整，请重新扫码。')
    const bytes=Uint8Array.from(atob(hash.slice(5).replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
    if(!Array.isArray(data)||data.length!==4)throw Error('菜单格式无法识别')
    const [version,title,pickup,rows]=data
    const valid=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)
    if(typeof version!=='string'||!/^[0-9A-F]{8}$/.test(version)||!valid(title,40)||!valid(pickup,90)||
      !Array.isArray(rows)||rows.length<1||rows.length>12)throw Error('菜单信息不完整')
    const ids=new Set()
    const products=rows.map(row=>{
      if(!Array.isArray(row)||row.length!==3)throw Error('品项格式不正确')
      const [id,name,price]=row
      if(typeof id!=='string'||!/^[A-L]$/.test(id)||ids.has(id)||!valid(name,30)||
        !Number.isSafeInteger(price)||price<=0||price>9999999)throw Error('请向门店重新获取品项')
      ids.add(id)
      return {id,name,price}
    })
    return {version,title,pickup,products}
  }
  function customerPage(input) {
    const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
    const title=esc(plain(input.title,'团单名称',40))
    const pickup=esc(plain(input.pickup,'交付说明',90))
    const items=menu(input.items)
    const prices=items.map(({id,price})=>({id,price}))
    const fields=items.map(p=>'<label><span>'+p.id+' · '+esc(p.name)+'<small>'+cash(p.price)+' / 杯</small></span><input aria-label="'+p.id+' 杯数" id="qty'+p.id+'" inputmode="numeric" maxlength="3" placeholder="0"></label>').join('')
    return [
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' · 凑杯</title>',
      '<style>body{max-width:480px;margin:0 auto;padding:24px 16px;background:#f3f4ed;color:#123f35;font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}h1{font-size:26px;margin:8px 0}section{background:white;border-radius:18px;padding:16px;margin:16px 0}label{display:flex;align-items:center;gap:14px;justify-content:space-between;padding:12px 0;border-bottom:1px solid #e4eadf}small{display:block;color:#47655b}input,button,textarea{font:inherit;color:inherit;border:1px solid #cedccf;border-radius:10px;padding:10px;box-sizing:border-box;width:100%}input{width:80px}#code{width:130px}button{background:#113f35;color:white;font-weight:700}button:disabled{opacity:.5}strong{display:block;font-size:22px;margin:12px 0}#note{margin:8px 0}</style>',
      '<main><small>◒ 凑杯　/　意向接龙　·　'+revision(input)+'</small><h1>'+title+'</h1><div>'+pickup+'</div>',
      '<section><label>取杯码<input id="code" maxlength="12" placeholder="例如 K07" autocomplete="off"></label>'+fields+'</section>',
      '<strong id="total" aria-live="polite"></strong><textarea id="line" rows="2" aria-label="接龙内容" readonly></textarea><button id="copy" disabled>复制我的接龙</button><div id="note" role="status"></div>',
      '<small>本页只生成文字，不自动下单或付款。请将接龙发给组织者，等待确认。改单请用原码重发完整内容，取消请发送原码和“取消”。</small></main>',
      '<scr'+'ipt>('+orderForm.toString()+')('+JSON.stringify(prices)+','+JSON.stringify(revision(input))+')<'+'/script></html>'
    ].join('\n')
  }

  function publicText(report) {
    if (!report.ok) return ''
    return [report.title + ' · 待确认',
      ...report.rows.filter(x => x.qty).map(x => x.id + ' ' + x.name + ' × ' + x.qty + ' · 单价 ' + cash(x.price) + ' · ' + cash(x.subtotal)),
      report.orders.length + ' 单 / ' + report.units + ' 杯 · 合计 ' + cash(report.sales),
      report.pickup, '请核对品项与金额，变更后重新确认。'].join('\n')
  }
  function manifest(report) {
    check(report.ok, '请先解决核对项')
    return {
      title: report.title, pickup: report.pickup, summary:publicText(report),
      orders:report.orders.map(({code,parts,quantity,total}) => ({code,parts,quantity,total}))
    }
  }
  // A portable handoff contains only accepted rows, never the unparsed paste.
  function checkpoint(input,codes) {
    const r=analyze(input)
    check(r.ok,'请先确认团单')
    const stamped=r.orders.map(o=>o.code+' '+o.parts.replaceAll('×','')+
      (o.stamp?' #'+r.version+':'+(o.total/100).toFixed(2):'')).join('\n')
    const clean={
      title:r.title,pickup:r.pickup,capacity:String(Number(input.capacity)),
      fee:(r.fee/100).toFixed(2),goal:(r.goal/100).toFixed(2),strict:input.strict===true,
      items:r.rows.map(i=>({id:i.id,name:i.name,price:(i.price/100).toFixed(2),cost:(i.cost/100).toFixed(2),stock:String(i.stock)})),
      text:stamped
    }
    const valid=new Set(r.orders.map(o=>o.code))
    check(Array.isArray(codes)&&new Set(codes).size===codes.length&&codes.every(code=>valid.has(code)),'领取码重复或不在团单中')
    return {input:clean,done:codes,version:r.version,sales:r.sales,units:r.units,balance:r.balance}
  }
  // Only cumulative, manually observed figures. No money moves here.
  function readAmount(value) {
    const s=String(value??'').trim()
    check(/^\d{1,10}(\.\d{1,2})?$/.test(s),'请输入非负金额，最多两位小数')
    const [whole,part='']=s.split('.')
    return Number(whole)*100+Number(part.padEnd(2,'0'))
  }
  function reconcile(slip,entries=[]) {
    check(Array.isArray(entries)&&entries.length<=slip.orders.length,'对账记录数量异常')
    const group=entries.some(x=>x?.code==='@GROUP')
    check(!group||entries.length===1,'整团与逐码不能重复登记，请先核实并重置原记录')
    const targets=group?[{code:'@GROUP',total:slip.orders.reduce((a,o)=>a+o.total,0)}]:slip.orders
    const records=new Map()
    for(const entry of entries){
      check(entry&&typeof entry.code==='string'&&!records.has(entry.code),'取杯码重复或无效')
      const {code,received,refunded,reduction}=entry
      check([received,refunded,reduction].every(n=>Number.isSafeInteger(n)&&n>=0&&n<1e12),'对账金额格式错误')
      check(refunded<=received,'累计退款不能超过累计收款')
      records.set(code,{code,received,refunded,reduction})
    }
    const totals={received:0,refunded:0,reduction:0,net:0,short:0,over:0,unknown:0,unchecked:0,settled:0}
    const rows=targets.map(o=>{
      const x=records.get(o.code)
      if(!x){
        totals.unknown++
        totals.unchecked+=o.total
        return {...o,checked:false,status:'未核对'}
      }
      records.delete(o.code)
      check(x.reduction<=o.total,'减免不能超过原单金额')
      const net=x.received-x.refunded
      const due=o.total-x.reduction
      const short=Math.max(0,due-net),over=Math.max(0,net-due)
      const row={...o,...x,net,due,short,over,checked:true,
        status:short?'少收 '+cash(short):over?'多收 '+cash(over):'已核平'}
      for(const key of ['received','refunded','reduction','net','short','over'])totals[key]+=row[key]
      if(!short&&!over)totals.settled++
      return row
    })
    check(records.size===0,'对账记录含未知取杯码')
    return {rows,totals,group}
  }
  function ledgerCSV(slip,done,entries){
    const {rows,group}=reconcile(slip,entries)
    const table=[['取杯码','领取状态','原价','减免','应收','累计收款','累计退款','净收','少收','多收','核对状态']]
    for(const o of rows)table.push([group?'整团':o.code,group?progress(slip,done).count+'/'+slip.orders.length+' 单已领':done.has(o.code)?'已领取':'待领取',
      ...['total','reduction','due','received','refunded','net','short','over'].map(k=>
        o[k]===undefined?'':(o[k]/100).toFixed(2)),o.status])
    return '\uFEFF'+table.map(r=>r.map(s=>'"'+s.replaceAll('"','""')+'"').join(',')).join('\r\n')
  }

  function backup(input,done,entries=[]) {
    const obj=checkpoint(input,Array.from(done))
    check(obj.input.text.length<=50000,'接龙过长，无法生成可恢复文件，请先导出领取表')
    const {totals}=reconcile(manifest(analyze(input)),entries)
    const ledger=entries.map(({code,received,refunded,reduction})=>({code,received,refunded,reduction}))
    return JSON.stringify({format:'coubei-handoff-2',savedAt:new Date().toISOString(),...obj,ledger,totals})
  }
  function restore(raw) {
    check(typeof raw==='string'&&raw.length<=600000,'请选择有效的交付备份')
    let data
    try{data=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('未能读取备份，请检查文件是否完整')}
    check(['coubei-handoff-1','coubei-handoff-2'].includes(data?.format) && data.input && typeof data.savedAt==='string' &&
      Number.isFinite(Date.parse(data.savedAt)),'请选择凑杯交付备份，不支持菜单或 CSV')
    const clean=checkpoint(data.input,data.done)
    for(const key of ['version','sales','units','balance']){
      check(clean[key]===data[key],'复算结果不符，请检查订单、单价与成本')
    }
    check(data.input.text===clean.input.text,'订单格式已改变，请使用原始备份')
    const legacy=data.format==='coubei-handoff-1'
    check(!legacy||(!('ledger' in data)&&!('totals' in data)),'旧版备份不能包含收款记录')
    const ledger=legacy?[]:data.ledger
    check(Array.isArray(ledger),'缺少对账记录')
    const {totals}=reconcile(manifest(analyze(clean.input)),ledger)
    check(legacy||Object.keys(totals).every(k=>totals[k]===data.totals?.[k]),'对账合计与明细不符')
    return {...clean,ledger,totals,savedAt:new Date(data.savedAt).toISOString()}
  }
  function labels(r, done=new Set()) {
    check(r.ok, '请先解决核对项')
    const positions=new Map()
    const result=[]
    for(const item of r.rows){
      for(const o of r.orders){
        if(done.has(o.code))continue
        const qty=o.picks[item.id]||0
        for(let i=0;i<qty;i++){
          const seq=(positions.get(o.code)||0)+1
          positions.set(o.code,seq)
          result.push({code:o.code, id:item.id, name:item.name, seq, quantity:o.quantity})
        }
      }
    }
    return result
  }
  function progress(slip, done) {
    const finished = slip.orders.filter(o => done.has(o.code))
    return {count:finished.length, units:finished.reduce((a,o) => a+o.quantity,0), total:slip.orders.length}
  }
  function csv(slip, done) {
    const rows = [['取杯码','品项编号及杯数','总杯数','金额（元）','领取状态'],
      ...slip.orders.map(o => [o.code,o.parts,o.quantity,(o.total/100).toFixed(2),done.has(o.code)?'已领取':'待领取'])]
    return '\uFEFF' + rows.map(a => a.map(s => '"' + String(s).replace(/"/g,'""') + '"').join(',')).join('\r\n')
  }
  return {scanLink,decodeScan,orderForm,reconcile,readAmount,ledgerCSV,backup,restore,revision,customerPage, reusable, encodeMenu, decodeMenu, analyze, parse, stress, maxDiscount, compareOffer, publicText, manifest, labels, progress, csv, cash, menu}
})()
if (typeof module !== 'undefined') module.exports = Batch
