import { registerSnippets, type SnippetDef } from './completions'

/** 内建常用代码片段（Sublime 风格，$1/$0 占位、Tab 跳转） */
const BUILTIN_SNIPPETS: SnippetDef[] = [
  // ---- JavaScript / TypeScript ----
  { name: 'console.log', tabTrigger: 'clog', scope: 'javascript,typescript', description: 'console.log', content: 'console.log(${1:value});' },
  { name: 'function', tabTrigger: 'fn', scope: 'javascript,typescript', description: 'function 声明', content: 'function ${1:name}(${2:params}) {\n\t${0}\n}' },
  { name: 'arrow function', tabTrigger: 'af', scope: 'javascript,typescript', description: '箭头函数', content: '(${1:params}) => {\n\t${0}\n}' },
  { name: 'import', tabTrigger: 'im', scope: 'javascript,typescript', description: 'import 模块', content: "import ${1:name} from '${2:module}'" },
  { name: 'if', tabTrigger: 'if', scope: 'javascript,typescript', description: 'if 语句', content: 'if (${1:条件}) {\n\t${0}\n}' },
  { name: 'if else', tabTrigger: 'iie', scope: 'javascript,typescript', description: 'if/else', content: 'if (${1:条件}) {\n\t${2}\n} else {\n\t${0}\n}' },
  { name: 'forEach', tabTrigger: 'fe', scope: 'javascript,typescript', description: 'forEach 循环', content: '${1:arr}.forEach((${2:item}) => {\n\t${0}\n})' },
  { name: 'try catch', tabTrigger: 'tc', scope: 'javascript,typescript', description: 'try/catch', content: 'try {\n\t${1}\n} catch (${2:err}) {\n\t${0}\n}' },

  // ---- Python ----
  { name: 'def', tabTrigger: 'def', scope: 'python', description: '函数定义', content: 'def ${1:name}(${2:params}):\n\t${0}' },
  { name: 'class', tabTrigger: 'cls', scope: 'python', description: '类定义', content: 'class ${1:Name}:\n\tdef __init__(self${2}):\n\t\t${0}' },
  { name: '__main__', tabTrigger: 'ifm', scope: 'python', description: 'if __name__', content: "if __name__ == '__main__':\n\t${0}" },

  // ---- HTML ----
  { name: 'html5', tabTrigger: 'html5', scope: 'html', description: 'HTML5 骨架', content: '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n\t<meta charset="UTF-8" />\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n\t<title>${1:标题}</title>\n</head>\n<body>\n\t${0}\n</body>\n</html>' },
  { name: 'div', tabTrigger: 'div', scope: 'html', description: 'div 标签', content: '<div class="${1:}">${0}</div>' },

  // ---- CSS ----
  { name: 'flex center', tabTrigger: 'flex', scope: 'css', description: 'flex 居中', content: 'display: flex;\nalign-items: center;\njustify-content: center;' },

  // ---- Markdown ----
  { name: 'table', tabTrigger: 'tbl', scope: 'markdown', description: 'Markdown 表格', content: '| 列1 | 列2 |\n| --- | --- |\n| ${1} | ${2} |' },
  { name: 'code block', tabTrigger: 'code', scope: 'markdown', description: '代码块', content: '```${1:js}\n${0}\n```' }
]

/** 注册内建 snippet（模块加载即生效，供所有文件使用） */
export function registerBuiltinSnippets(): void {
  registerSnippets(BUILTIN_SNIPPETS)
}