/// <reference types="./global.d.ts" />

import './style.css';
import { seq } from '@wopjs/async-seq';
import { downloadAndExtractNpmPackage } from './npm';

declare const $input: HTMLTextAreaElement
declare const $output: HTMLTextAreaElement

const rolldown_ = await import('/api/proxy/dist/index.browser.mjs')
const rolldown = rolldown_ as unknown as typeof import('rolldown')

interface IRolldownBinding {
  readonly __volume: {
    reset(): void;
    fromJSON(fileMap: { [x: string]: string }): void;
  }
}
const binding_ = await import('/api/proxy/dist/rolldown-binding.wasi-browser.js')
const binding = binding_ as unknown as IRolldownBinding

const queue = seq({ window: 1, dropHead: true })
function rebuild() {
  queue.schedule(() => doRebuild().catch(err => {
    $output.value = err.stack || String(err)
  }))
}

async function doRebuild() {
  const inputCode = $input.value
  $output.value = '// Bundling...'

  // Download dependencies.
  const packageSpecs = await scanImports(inputCode)
  const packages = await downloadPackages(packageSpecs)

  // Prepare virtual file system.
  binding.__volume.reset()
  const fileMap: { [x: string]: string } = Object.create(null)
  for (const pkg of packages) {
    for (const [path, entry] of Object.entries(pkg.files)) {
      fileMap[`node_modules/${pkg.name}/${path}`] = entry.text || ''
    }
  }
  fileMap['input.tsx'] = inputCode
  binding.__volume.fromJSON(fileMap)

  // Bundle.
  const warnings: string[] = []
  const bundle = await rolldown.rolldown({
    input: 'input.tsx',
    cwd: '/',
    onLog(level, log, logger) {
      if (level === 'warn') {
        warnings.push(String(log))
      } else {
        logger(level, log)
      }
    }
  })
  const result = await bundle.generate({ format: 'esm' })
  const out: string[] = []
  for (const chunk of result.output) {
    if (chunk.type === 'chunk') {
      out.push('// ' + chunk.fileName)
      out.push(chunk.code)
      out.push('')
    } else {
      out.push(`// ${chunk.fileName} [asset] (${chunk.source.length} bytes)`)
      out.push('')
    }
  }
  if (warnings.length) {
    out.push('// Warnings:')
    for (const warning of warnings) {
      out.push('// ' + warning.replace(/\n/g, '\n// '))
    }
    out.push('')
  }
  $output.value = out.join('\n')
}

async function downloadPackages(packageSpecs: ReadonlySet<string>) {
  return await Promise.all(Array.from(packageSpecs, downloadAndExtractNpmPackage))
}

async function scanImports(code: string): Promise<ReadonlySet<string>> {
  const packageSpecs = new Set<string>()
  let bundle = await rolldown.rolldown({
    input: 'input.tsx',
    cwd: '/',
    plugins: [{
      name: 'virtual-input',
      resolveId(id) {
        if (id === 'input.tsx') return id
        packageSpecs.add(stripSubpath(id))
        return { id, external: true }
      },
      load(id) {
        if (id === 'input.tsx') return code
      }
    }]
  })
  await bundle.generate()
  return packageSpecs
}

function stripSubpath(path: string) {
  const parts = path.split('/')
  return path[0] === '@' ? parts.slice(0, 2).join('/') : parts[0]
}

$input.oninput = $input.onchange = $input.onpaste = rebuild
$input.disabled = false

rebuild()
