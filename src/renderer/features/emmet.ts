/**
 * 基础 Emmet 缩写展开器（无依赖，纯函数）。
 * 支持常用语法：element、.class、#id、[attr]、{text}、> 嵌套、+ 兄弟、*n 重复、($) 序号、隐式 div。
 * 例：`ul>li.item*3` → `<ul><li class="item"></li>…×3</ul>`
 *     `.a.b` → `<div class="a b"></div>`
 */

interface EmmetNode {
  tag: string
  classes: string[]
  id: string
  attrs: [string, string | null][]
  text: string
  children: EmmetNode[]
  repeat: number
}

function parseGroup(input: string, i: { p: number }): EmmetNode[] {
  const nodes: EmmetNode[] = []
  while (i.p < input.length) {
    nodes.push(parseSeq(input, i))
    if (input[i.p] === '+') {
      i.p++
      continue
    }
    break
  }
  return nodes
}

function parseSeq(input: string, i: { p: number }): EmmetNode {
  let node = parseItem(input, i)
  while (input[i.p] === '>') {
    i.p++
    const child = parseSeq(input, i)
    node.children.push(child)
  }
  return node
}

function parseItem(input: string, i: { p: number }): EmmetNode {
  // 隐式 div：以 . # 开头
  let tag: string
  const c = input[i.p]
  if (c === '.' || c === '#') {
    tag = 'div'
  } else {
    const m = /^[a-zA-Z][a-zA-Z0-9:-]*/.exec(input.slice(i.p))
    if (!m) {
      i.p++
      return { tag: 'span', classes: [], id: '', attrs: [], text: '', children: [], repeat: 1 }
    }
    tag = m[0]
    i.p += m[0].length
  }

  const node: EmmetNode = { tag, classes: [], id: '', attrs: [], text: '', children: [], repeat: 1 }

  // .class #id
  while (i.p < input.length) {
    const ch = input[i.p]
    if (ch === '.') {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(input.slice(i.p))
      if (!m) break
      node.classes.push(m[1])
      i.p += m[0].length
    } else if (ch === '#') {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(input.slice(i.p))
      if (!m) break
      node.id = m[1]
      i.p += m[0].length
    } else {
      break
    }
  }

  // [attr] [attr=v]
  while (input[i.p] === '[') {
    let j = i.p + 1
    let depth = 1
    while (j < input.length && depth > 0) {
      if (input[j] === '[') depth++
      else if (input[j] === ']') depth--
      j++
    }
    const raw = input.slice(i.p + 1, j - 1)
    const eq = raw.indexOf('=')
    if (eq >= 0) node.attrs.push([raw.slice(0, eq), raw.slice(eq + 1)])
    else node.attrs.push([raw, null])
    i.p = j
  }

  // *n
  if (input[i.p] === '*') {
    const m = /^\*([0-9]+)/.exec(input.slice(i.p))
    if (m) {
      node.repeat = Math.max(1, parseInt(m[1], 10))
      i.p += m[0].length
    }
  }

  // {text}
  if (input[i.p] === '{') {
    const j = input.indexOf('}', i.p + 1)
    if (j >= 0) {
      node.text = input.slice(i.p + 1, j)
      i.p = j + 1
    }
  }

  return node
}

function render(nodes: EmmetNode[], baseIndex: number): string {
  let out = ''
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[k]
    const count = n.repeat
    for (let r = 0; r < count; r++) {
      const idx = baseIndex + k * count + r
      // ($) 序号占位
      const num = idx + 1
      const classes = n.classes.length ? ` class="${n.classes.join(' ')}"` : ''
      const id = n.id ? ` id="${n.id}"` : ''
      const attrs = n.attrs
        .map(([k2, v]) => {
          if (v == null) return ` ${k2}`
          const val = v.replace(/\$/g, String(num))
          const alreadyQuoted = (val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))
          return alreadyQuoted ? ` ${k2}=${val}` : ` ${k2}="${val}"`
        })
        .join('')
      if (n.children.length && !n.text) {
        out += `<${n.tag}${id}${classes}${attrs}>\n${render(n.children, idx * 1000)}</${n.tag}>\n`
      } else {
        out += `<${n.tag}${id}${classes}${attrs}>${n.text}</${n.tag}>\n`
      }
    }
  }
  return out
}

export function expandAbbreviation(abbr: string): string {
  const t = abbr.trim()
  if (!t || !/[a-zA-Z.#[\]{}>+*]/.test(t)) return abbr
  try {
    const i = { p: 0 }
    const nodes = parseGroup(t, i)
    if (i.p < t.length - 1 && t[i.p] !== '+' && t[i.p] !== '>') {
      // 解析未能完全消费，说明不是合法缩写，原样返回
      if (!/[>+*]/.test(t)) return abbr
    }
    return render(nodes, 0).replace(/\n$/, '')
  } catch {
    return abbr
  }
}