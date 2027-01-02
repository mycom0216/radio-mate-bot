import {readFileSync} from 'node:fs';

// Read before sending headers so a missing asset can still receive an error response.
export function sendStaticFile(res,file,headers){
  let content;
  try{content=readFileSync(file);}
  catch(error){
    if(error.code==='ENOENT'||error.code==='ENOTDIR')
      throw Object.assign(Error('요청한 파일을 찾을 수 없습니다.'),{status:404});
    throw error;
  }
  res.writeHead(200,headers);
  res.end(content);
}
