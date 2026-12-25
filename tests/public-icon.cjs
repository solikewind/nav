// 本机没有 Worker 的公网出口限制。只允许直接连接到校验过的公网 IPv4。
const dns=require('node:dns');
const https=require('node:https');
const {BlockList,isIPv4}=require('node:net');
const {Readable}=require('node:stream');

const blocked=new BlockList();
for(const [network,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
  ['203.0.113.0',24],['224.0.0.0',3],
])blocked.addSubnet(network,bits);

function publicLookup(host,_options,done) {
  // 在 TLS 连接自己的 lookup 中检查，避免检查后重新解析；证书仍按原域名验证。
  dns.lookup(host,4,(error,address)=>{
    if(error)return done(error);
    if(!isIPv4(address)||blocked.check(address))return done(Error('仅支持公网 IPv4'));
    done(null,address,4);
  });
}

module.exports=function fetchPublicResource(url,{headers,signal}) {
  return new Promise((resolve,reject)=>{
    // 不继承浏览器的请求头，不复用其他连接。https.get 不自动跟随跳转。
    https.get(url,{headers,signal,agent:false,family:4,lookup:publicLookup},res=>{
      if(res.statusCode!==200){res.destroy();resolve(Response.error());return;}
      const metadata=new Headers();
      for(const key of ['content-length','content-type'])if(res.headers[key])metadata.set(key,res.headers[key]);
      resolve(new Response(Readable.toWeb(res),{headers:metadata}));
    }).on('error',reject);
  });
};
