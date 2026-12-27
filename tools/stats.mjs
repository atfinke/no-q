// Local, operator-only report. The caller supplies read-only D1 access.
// All linking, percentiles and counting stay inside the database.
const DAY=86400000;
export async function report(query){
 const now=Date.now(),from=now-now%DAY-27*DAY;
 const rolls=(sql)=>query(`WITH rolls AS (
   SELECT mode,started,detail,json_extract(detail,'$.elapsedMs') ms,
    json_extract(detail,'$.layouts') layouts,json_extract(detail,'$.peak') peak
   FROM qmetrics WHERE started>=? AND started<=?
  ) `+sql,[from,now]);
 const totals=await rolls(`
  SELECT mode,COUNT(*) started,SUM(layouts>0) solved,COUNT(ms) timed,
   SUM(layouts) layouts,SUM(json_extract(detail,'$.moves')) moves,
   SUM(json_extract(detail,'$.rerolled')) rerolled,
   SUM(json_extract(detail,'$.checks')) checks,
   SUM(json_extract(detail,'$.validationErrors')) validationErrors,
   SUM(layouts=0 AND json_extract(detail,'$.rerolled')) abandoned,
   SUM(json_array_length(detail,'$.contributors')>=2) collaborative,
   SUM(json_extract(detail,'$.filled')) filled,SUM(json_extract(detail,'$.resumes')) resumes
  FROM rolls GROUP BY mode`);
 const times=await rolls(`, ranked AS (
   SELECT mode,ms,row_number() OVER (PARTITION BY mode ORDER BY ms) i,
    COUNT(*) OVER (PARTITION BY mode) n FROM rolls WHERE ms IS NOT NULL
  ) SELECT mode,AVG(CASE WHEN i IN ((n+1)/2,(n+2)/2) THEN ms END) medianMs,
    MAX(CASE WHEN i=(9*n+9)/10 THEN ms END) p90Ms FROM ranked GROUP BY mode`);
 const users=await rolls(`, people AS (
   SELECT 'solo' mode,json_extract(detail,'$.profile') profile,started FROM rolls WHERE mode='solo'
   UNION ALL SELECT 'together',p.value,started FROM rolls,json_each(detail,'$.contributors') p WHERE mode='together'
  ), dates AS (
   SELECT mode,profile,COUNT(DISTINCT started/${DAY}) days FROM people GROUP BY mode,profile
  ) SELECT mode,COUNT(*) profiles,SUM(days>1) AS repeatProfiles FROM dates GROUP BY mode`);
 function summary(mode){
  const m=totals.find(r=>r.mode===mode)||{},t=times.find(r=>r.mode===mode),p=users.find(r=>r.mode===mode);
  return {started:m.started||0,solved:m.solved||0,timed:m.timed||0,medianMs:t?.medianMs??null,p90Ms:t?.p90Ms??null,
   moves:m.moves||0,layouts:m.layouts||0,rerolled:m.rerolled||0,abandoned:m.abandoned||0,profiles:p?.profiles||0,returning:p?.repeatProfiles||0};
 }
 const single=totals.find(r=>r.mode==='solo'),shared=totals.find(r=>r.mode==='together'),room=totals.find(r=>r.mode==='room');
 const groups=await rolls(`SELECT CASE WHEN peak>=4 THEN '4–8' ELSE CAST(peak AS TEXT) END players,
  COUNT(*) rounds FROM rolls WHERE mode='together' GROUP BY players ORDER BY players`);
 const shapes=await rolls(`SELECT json_extract(detail,'$.words') words,COUNT(*) rounds
  FROM rolls WHERE mode='solo' AND layouts>0 GROUP BY words ORDER BY words`);
 const sources=await rolls(`SELECT json_extract(detail,'$.source') source,COUNT(*) starts FROM rolls
  WHERE mode='solo' AND json_extract(detail,'$.source') IS NOT NULL GROUP BY source ORDER BY starts DESC`);
 const difficulty=await rolls(`SELECT json_extract(detail,'$.vowels') vowels,json_extract(detail,'$.rare') rare,
  COUNT(*) started,SUM(layouts>0) solved,SUM(json_extract(detail,'$.rerolled')) rerolled
  FROM rolls WHERE mode='solo' GROUP BY vowels,rare ORDER BY vowels,rare`);
 // Together stores the identical layout once per recipient. Count it once.
 const words=await query(`
  WITH layouts AS (
   SELECT game_id,layout,json_extract(detail,'$.words') entries FROM qsolutions
   WHERE solved_at>=? AND solved_at<=? AND json_extract(detail,'$.mode') IS NOT 'physical'
   GROUP BY game_id,layout
  )
  SELECT w.value word,COUNT(*) count FROM layouts,json_each(entries) w
  GROUP BY w.value ORDER BY count DESC,word LIMIT 20`,[from,now]);
 const windows=await query(`
  WITH periods(label,cutoff,duration) AS (VALUES ('all',?,NULL),('day',?,${DAY}),('week',?,${7*DAY})),
  eligible AS (
   SELECT code,json_extract(detail,'$.solvedAt') created FROM qchallenges
   WHERE json_extract(detail,'$.solvedAt')>=? AND json_extract(detail,'$.solvedAt')<=?
  ), periods_by_code AS (
   SELECT p.label,c.code,COALESCE(c.created+p.duration,p.cutoff) deadline
   FROM eligible c JOIN periods p ON c.created<=p.cutoff
  ), activity AS (
   SELECT p.label,p.code,deadline,
    EXISTS(SELECT 1 FROM qchallenge_views v WHERE v.code=p.code AND v.opened_at<=p.deadline) viewed,
    a.device,json_extract(a.detail,'$.solvedAt') completed,a.compared_at
   FROM periods_by_code p LEFT JOIN qattempts a ON a.code=p.code AND a.started_at<=p.deadline
  )
  SELECT label,COUNT(DISTINCT code) created,
   COUNT(DISTINCT CASE WHEN viewed OR device IS NOT NULL THEN code END) opened,
   COUNT(DISTINCT CASE WHEN device IS NOT NULL THEN code END) joined,
   COUNT(DISTINCT CASE WHEN completed<=deadline THEN code END) solved,
   COUNT(DISTINCT device) profiles,COUNT(device) starts,
   COUNT(CASE WHEN completed<=deadline THEN 1 END) wins,
   COUNT(CASE WHEN compared_at<=deadline THEN 1 END) compared
  FROM activity GROUP BY label`,[now,now-7*DAY,now-7*DAY,from,now]);
 const challenges={};
 for(const key of ['all','day','week']){
  const {label,...counts}=windows.find(row=>row.label===key)||{created:0,opened:0,joined:0,solved:0,profiles:0,starts:0,wins:0,compared:0};
  challenges[key]=counts;
 }
 return {version:1,days:28,asOf:new Date(now).toISOString(),
  solo:{...summary('solo'),checks:single?.checks||0,validationErrors:single?.validationErrors||0},
  together:{...summary('together'),rooms:room?.started||0,filled:room?.filled||0,resumes:room?.resumes||0,collaborative:shared?.collaborative||0,groups},
  challenges,shapes,sources,difficulty,words};
}
