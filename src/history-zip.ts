import { crc32,deflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { check } from './process.ts'

export const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
export const maxBytes=32*1024*1024
const limit='归档过大，请减少任务组、差异或截图。'

// Small, bounded ZIP32 writer. Only application-generated ASCII paths are accepted.
// The app never unpacks user input or executes files from an archive.
export class HistoryZip {
  private files=new Map<string,Buffer>()
  private size=0
  add(name:string,body:Buffer|string){
    check(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[a-zA-Z0-9]+$/.test(name)&&name.length<=160&&!this.files.has(name),limit)
    const data=Buffer.isBuffer(body)?body:Buffer.from(body)
    this.size+=data.length
    check(this.size<=maxBytes&&this.files.size<1000,limit)
    this.files.set(name,data)
  }
  finish(now:Date){
    this.add('SHA256SUMS.txt',[...this.files].map(([name,file])=>digest(file)+'  '+name+'\n').join(''))
    const body:Buffer[]=[],directory:Buffer[]=[]
    let offset=0
    const date=(Math.max(0,Math.min(127,now.getFullYear()-1980))<<9)|((now.getMonth()+1)<<5)|now.getDate()
    const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1)
    for(const [path,raw] of this.files){
      const name=Buffer.from(path)
      const file=path.endsWith('.png')?raw:deflateRawSync(raw,{level:5})
      const local=Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50)
      local.writeUInt16LE(20,4)
      local.writeUInt16LE(file===raw?0:8,8)
      local.writeUInt16LE(time,10)
      local.writeUInt16LE(date,12)
      local.writeUInt32LE(crc32(raw),14)
      local.writeUInt32LE(file.length,18)
      local.writeUInt32LE(raw.length,22)
      local.writeUInt16LE(name.length,26)
      const record=Buffer.alloc(46)
      record.writeUInt32LE(0x02014b50)
      record.writeUInt16LE(20,4)
      local.copy(record,6,4,30)
      record.writeUInt32LE(offset,42)
      directory.push(record,name)
      body.push(local,name,file)
      offset+=local.length+name.length+file.length
    }
    const table=Buffer.concat(directory)
    const end=Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(this.files.size,8)
    end.writeUInt16LE(this.files.size,10)
    end.writeUInt32LE(table.length,12)
    end.writeUInt32LE(offset,16)
    const binary=Buffer.concat([...body,table,end])
    check(binary.length<=maxBytes,limit)
    return {binary,files:this.files.size}
  }
}
