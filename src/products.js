import {ServiceError,generate,previous} from './ai.js';

function invalid(message,status=400){throw new ServiceError(message,status)}
function field(data,key,max){
  const value=data[key];
  if(typeof value!=='string'||!value.trim()||value.trim().length>max)invalid('상품명, 출처, 유효 기간과 자료 내용을 확인해 주세요.');
  return value.trim();
}
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
export async function catalog(db){
  return {today:today(),products:(await db.prepare('SELECT id,title,source,valid_until,version FROM products ORDER BY title').all()).results};
}
export async function productAction(env,data){
  const db=env.DB;
  if(data.action==='save'){
    const values=[field(data,'title',100),field(data,'source',500),field(data,'facts',12000),field(data,'valid_until',10)];
    const date=values[3];
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)
      invalid('유효 기간을 확인해 주세요.');
    const row=data.product==null?
      await db.prepare('INSERT INTO products(title,source,facts,valid_until) VALUES(?,?,?,?) RETURNING id').bind(...values).first():
      await db.prepare('UPDATE products SET title=?,source=?,facts=?,valid_until=?,version=version+1 WHERE id=? AND version=? RETURNING id').bind(...values,data.product,data.version).first();
    if(!row)invalid('자료가 변경되었습니다. 다시 열어 주세요.',409);
    return row;
  }
  if(!Number.isSafeInteger(data.product))invalid('상품을 선택해 주세요.');
  const product=await db.prepare('SELECT * FROM products WHERE id=?').bind(data.product).first();
  if(!product)invalid('상품을 찾을 수 없습니다.',404);
  if(data.action==='read')return product;
  if(data.action!=='draft')invalid('지원하지 않는 작업입니다.');
  if(product.valid_until<today())invalid('유효 기간이 지난 상품입니다. 자료를 갱신해 주세요.',409);
  if(product.version!==data.version)invalid('상품 자료가 변경되었습니다. 다시 선택해 주세요.',409);
  const latest=await db.prepare('SELECT id,side,ja,stamp FROM messages WHERE chat=? ORDER BY stamp DESC,id DESC LIMIT 1').bind(data.id).first();
  if(!latest||latest.side!=='customer'||latest.id!==data.message)invalid('최신 고객 문의를 확인해 주세요.',409);
  const ko=await generate(env,'product',{question:latest.ja,today:today(),product},await previous(db,data.id,latest));
  return {ko,product};
}
