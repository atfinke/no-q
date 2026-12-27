// Offline acceptance counts for cutover reconciliation and issue #17.
// IDs stay inside SQLite. Never emit individual events or run on gameplay paths.
import {DatabaseSync} from 'node:sqlite';

export function accepted(db){
 const modes=db.prepare(`
  WITH layouts AS (
   SELECT CASE WHEN participants IS NOT NULL THEN 'together'
     WHEN json_extract(detail,'$.mode')='physical' THEN 'physical' ELSE 'solo' END AS mode,
    CASE WHEN participants IS NULL THEN device ELSE '' END AS profile,game_id,layout,
    MIN(json_extract(detail,'$.elapsedMs')) AS ms
   FROM qsolutions GROUP BY mode,profile,game_id,layout
  ), games AS (
   SELECT mode,COUNT(*) AS layouts,MIN(ms) AS firstMs FROM layouts GROUP BY mode,profile,game_id
  )
  SELECT mode,COUNT(*) AS games,SUM(layouts) AS layouts,COUNT(firstMs) AS timed
  FROM games GROUP BY mode ORDER BY mode
 `).all();
 const challenge=db.prepare(`
  WITH opened AS (
    SELECT code,device FROM qchallenge_views UNION SELECT code,device FROM qattempts
  )
  SELECT (SELECT COUNT(*) FROM qchallenges) AS created,
    COUNT(*) AS opened,COUNT(a.started_at) AS started,COUNT(a.detail) AS solved,
    COUNT(CASE WHEN a.show_time=1 THEN json_extract(a.detail,'$.elapsedMs') END) AS timed
  FROM opened o JOIN qchallenges c ON c.code=o.code
  LEFT JOIN qattempts a ON a.code=o.code AND a.device=o.device
  WHERE o.device<>c.owner
 `).get();
 return {version:1,modes,challenge};
}
if(import.meta.main){
 const db=new DatabaseSync(process.argv[2],{readOnly:true});
 try{db.exec('PRAGMA trusted_schema=OFF; BEGIN');console.log(JSON.stringify(accepted(db)))}finally{db.close()}
}
