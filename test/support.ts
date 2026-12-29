import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
export function testDirectory(){
  const dir=resolve(process.env.QZ_TEST_HOME||'.working/tests')
  if(/^c:/i.test(dir))throw Error('请在非系统盘运行测试 / Choose a non-system test drive.')
  mkdirSync(dir,{recursive:true})
  return dir
}
