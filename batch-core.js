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
      latest.set(code, {code, line, picks, cancelled})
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
    let sales = 0, units = 0, costs = 0
    const issues = []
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
    return {...parsed, orders, title, pickup, rows, sales, costs, fee, goal, balance, units, issues,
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
  return {reusable, encodeMenu, decodeMenu, analyze, parse, stress, maxDiscount, compareOffer, publicText, manifest, labels, progress, csv, cash, menu}
})()
if (typeof module !== 'undefined') module.exports = Batch
