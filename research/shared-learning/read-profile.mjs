import {verifyApprovedProfile} from '../../ui/learning-policy-runtime.mjs';
const hex=/^[a-f0-9]{64}$/;
const reply=(status,data)=>new Response(status===204?null:JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function readApprovedProfile(req,env,authenticate){
 if(req.method!=='GET')return reply(405,{error:'READ_ONLY'});
 if(!env?.LEARNING_DB||typeof authenticate!=='function')return reply(503,{error:'NOT_CONFIGURED'});
 if(!await authenticate(req,env))return reply(401,{error:'AUTH_REQUIRED'});
 const url=new URL(req.url),regulation=url.searchParams.get('regulation'),engineVersion=url.searchParams.get('engineVersion'),basePolicy=url.searchParams.get('basePolicy');
 if(!/^([A-Z]\/){1,5}[A-Z]$/.test(regulation||'')||!hex.test(engineVersion||'')||!hex.test(basePolicy||''))return reply(400,{error:'INVALID_VERSION'});
 let row;
 try{row=await env.LEARNING_DB.prepare('SELECT a.policy_version,a.evidence_sha,p.model_json FROM approved_learning_policy a JOIN learning_policy_profiles p ON a.policy_version=p.policy_version AND a.regulation=p.regulation AND a.engine_version=p.engine_version WHERE a.regulation=? AND a.engine_version=? AND p.base_policy=? AND a.approved=1').bind(regulation,engineVersion,basePolicy).first();}catch{return reply(503,{error:'PROFILE_UNAVAILABLE'});}
 if(!row)return reply(204);
 const manifest={approved:true,regulation,engineVersion,policyVersion:row.policy_version,evidenceSha:row.evidence_sha,modelJSON:row.model_json};
 if(!await verifyApprovedProfile(manifest,{regulation,engineVersion,basePolicy}))return reply(204);
 return reply(200,manifest);
}
