import { inspectPoi } from './poi.js';
import { loadLiteralAllowlistFile } from './poi-literals.js';
import { checkLiterals, scrubLiterals } from './literals.js';
import { writeLiteralClassification } from './literal-classes.js';
import { rightsReport } from './rights.js';
import { inspectVintages } from './vintage.js';
import { parseArgs } from 'node:util';
import { acquireSources, loadSources, acquisitionExitCode } from './acquire.js';
import { inspectCityGml } from './citygml.js';
import { crsRoundtrip, frameFromEnvelope } from './crs.js';
import { citygmlToGlb } from './convert.js';
import { inspectNetwork } from './network.js';
import { gapPacket } from './gaps.js';
import { parseBboxLocal } from './filters.js';
import { generateOverlapReports } from './overlap.js';
import { ensurePrivateStore, docsRoot } from './common.js';
import { join } from 'node:path';
import { invalidateRealRunReceipt } from './history.js';
import { createStationEnuFrame, type StationVerticalMode } from './station-enu.js';
import { contextGlb } from './context.js';
import { csvProfileCommand } from './csv-profile-report.js';
import { contextOverlay, parseOverlayKinds } from './context-overlay.js';
import { contextLandmarks } from './context-landmarks.js';
import { s03TransformCheck } from './s03-transform.js';
import { s03Positions } from './s03-positions.js';
import { CRS_UNKNOWN, s03Paths } from './s03-paths.js';
import { s03NavGraph } from './s03-nav-graph.js';
import { s03NavGraphRoute } from './s03-nav-graph-route.js';
import { s03NavGraphPublish } from './s03-nav-graph-publish.js';
import { s03PrivateSeam } from './s03-private-seam.js';
import { s03Levels } from './s03-levels.js';
import { buildStation } from './station-build.js';
import { stationShells } from './station-shells.js';
import { floorRegister } from './floor-register.js';
import { floorLandmarks } from './floor-landmarks.js';
import { floorOcr } from './floor-ocr.js';
import { floorOcrScore } from './floor-ocr-score.js';
import { floorEntrancesScore } from './floor-entrances-score.js';
import { floorShopsBatch, floorShopsDiff } from './floor-shops-batch.js';
import { floorShopsScore } from './floor-shops-score.js';
import { floorShops } from './floor-shops.js';
import { floorEntrances } from './floor-entrances.js';
import { floorRegionsClassify } from './floor-regions-classify.js';
import { floorRegionsScore } from './floor-regions-score.js';
import { floorRegions } from './floor-regions.js';
import { osmCoverage } from './osm-coverage.js';

const MAX_REPAIR_BATCHES = 16;

async function main() {
  const argv=process.argv.slice(2);
  // A negative EN bbox is one explicit string value, rather than another CLI option.
  for(let i=0;i<argv.length-1;i++)if(argv[i]==='--bbox-local'&&argv[i+1].startsWith('-')&&!argv[i+1].startsWith('--'))argv.splice(i,2,`--bbox-local=${argv[i+1]}`);
  const { values, positionals } = parseArgs({ args:argv,allowPositionals:true, options:{offline:{type:'boolean'},all:{type:'boolean'},frame:{type:'string'},'bbox-local':{type:'string'},ids:{type:'string'},'max-polygons':{type:'string'},radius:{type:'string'},'clip-radius':{type:'string'},'exit-radius':{type:'string'},merge:{type:'string'},variant:{type:'string'},kinds:{type:'string'},'no-glb':{type:'boolean'},sources:{type:'string'},out:{type:'string'},vertical:{type:'string'},crs:{type:'string'},run:{type:'string'},from:{type:'string'},to:{type:'string'},'held-diagnostic':{type:'boolean'},'private-tier':{type:'boolean'},drape:{type:'boolean'},publish:{type:'boolean'},viewer:{type:'boolean'},'repair-batches':{type:'string'},multiscale:{type:'boolean'},model:{type:'string'},help:{type:'boolean'}} });
  const [command,...args]=positionals;
  const batches=values['repair-batches'];
  if(batches!==undefined&&(command!=='station-build'||!/^[1-9]\d*$/.test(batches)||Number(batches)>MAX_REPAIR_BATCHES))throw new Error(`--repair-batches is for station-build and takes a whole number from 1 to ${MAX_REPAIR_BATCHES}`);
  if(values.model!==undefined && command!=='station-vertical' && command!=='station-elevation')throw new Error('--model is for station-vertical or station-elevation only');
  if(values.multiscale&&command&&command!=='floor-ocr')throw new Error('--multiscale is for floor-ocr only');
  if(command !== 's03-private-seam')ensurePrivateStore();
  if(values.help || !command){console.log('station-build <profile.json> <source.gml|archive.zip> [--viewer] [--repair-batches 1..16] | station-elevation <gteki-dir> [survey.csv] [--model <station-build-dir>] | station-landings <gteki-dir> <station-build-dir> | station-vertical <gteki-dir> [reference-gteki-dir] [--model <station-build-output-dir>] | station-shells <station-build-output-dir> <manifest.json> | floor-register <station-build-output-dir> <manifest.json> | floor-landmarks <samples.json> | floor-ocr <ocr.json> [--multiscale] | floor-ocr-score <ocr.json> <truth.json> <ocr-report.json> | floor-entrances-score <ocr.json> <entrance-truth.json> <ocr-report.json> [entrances.json] | floor-shops-batch <batch.json> | floor-shops-diff <before-dir> <after-dir> | floor-shops-score <ocr.json> <ocr-report.json> <space.json> <shop-truth.json> [shop-output-dir] | floor-shops <ocr.json> <ocr-report.json> <space.json> [--viewer] | floor-entrances <ocr.json> <ocr-report.json> | floor-regions-classify <ocr.json> <ocr-report.json> | floor-regions-score <ocr.json> <region-truth.json> <ocr-report.json> [region-candidates.json|region-classes.json] | floor-regions <ocr.json> <ocr-report.json> | sources | acquire <source_id...> [--all] [--offline] | inspect-citygml <source_id> | frame-from-envelope <source_id> <frame_id> | crs-roundtrip <frame_id> | citygml-to-glb <source_id> --frame <frame_id> [--bbox-local minE,minN,maxE,maxN] [--ids id1,id2] [--max-polygons N] | station-frame <station> [frame_id] [--vertical per_feature_ground] | context-glb <station> [--radius M] [--exit-radius M] [--merge none|kind|tiles:<size_m>] [--variant high|low] [--kinds bldg,tran] [--sources id1,id2] | context-overlay <station> [--radius M] [--exit-radius M] [--kinds station,railway,border] [--clip-radius M|0|none] [--no-glb] | context-landmarks <station> [--radius M] | s03-transform-check | s03-positions | s03-paths [--crs <label>] | s03-nav-graph | s03-nav-graph-route --run <run_id> --held-diagnostic [--from <poi_id> --to <poi_id>] | s03-nav-graph-publish --run <run_id> --publish | s03-private-seam --run <run_id> --out <file> --private-tier [--drape] | s03-levels --out <file> --private-tier | osm-coverage <station> | inspect-network <source_id> | inspect-poi <source_id> | csv-profile <source_id[:doc_id]...> [--out docs/gis/research/<file>.md] | check-literals (alias check-poi-literals) | literals-report | scrub-literals <path...> | inspect-vintages | rights-report | overlap | gap-packet');return;}
  const requireArg=(index:number):string=>{if(!args[index])throw new Error(`Missing argument ${index+1} for ${command}`);return args[index];};
  const writesReports=['inspect-citygml','frame-from-envelope','station-frame','crs-roundtrip','citygml-to-glb','inspect-network','inspect-poi','inspect-vintages','rights-report','literals-report','scrub-literals','overlap','gap-packet'].includes(command)||(command==='acquire'&&!values.offline)||(command==='csv-profile'&&values.out!==undefined);
  if(writesReports&&process.env.GTEKI_GIS_REAL_RUN!=='1')await invalidateRealRunReceipt(`gis ${positionals.join(' ')}`);
  let result:unknown;
  switch(command){
    case 'station-build': {
      if (args.length !== 2 || Object.keys(values).some(key => key !== 'viewer' && key !== 'repair-batches')) throw new Error('station-build <profile.json> <source.gml|archive.zip> [--viewer] [--repair-batches 1..16]');
      result = await buildStation(args[0], args[1], values.viewer, batches === undefined ? undefined : Number(batches));
      break;
    }
    case 'station-elevation': {
      if (args.length<1 || args.length>2 || Object.keys(values).some(k=>k!=='model') || values.model==='') {
        throw new Error('station-elevation <gteki-dir> [survey.csv] [--model <station-build-dir>]');
      }
      const { stationElevation }=await import('./station-elevation.js');
      result=await stationElevation(args[0],args[1],values.model);
      break;
    }
    case 'station-landings': {
      if (args.length!==2 || Object.keys(values).length) throw new Error('station-landings <gteki-dir> <station-build-dir>');
      const { stationLandings } = await import('./station-landings.js');
      result=await stationLandings(args[0],args[1]);
      break;
    }
    case 'station-vertical': {
      if (args.length < 1 || args.length > 2 || Object.keys(values).some(k => k !== 'model') || values.model === '') {
        throw new Error('station-vertical <gteki-dir> [reference-gteki-dir] [--model <station-build-output-dir>]');
      }
      const { stationVertical } = await import('./station-vertical.js');
      result = await stationVertical(args[0], args[1], values.model);
      break;
    }
    case 'station-shells': {
      if (args.length !== 2 || Object.keys(values).length) throw new Error('station-shells <station-build-output-dir> <manifest.json>');
      result = await stationShells(args[0], args[1]);
      break;
    }
    case 'floor-register': {
      if (args.length !== 2 || Object.keys(values).length) throw new Error('floor-register <station-build-output-dir> <manifest.json>');
      const registered = await floorRegister(args[0], args[1]);
      if (registered.status === 'rejected') process.exitCode = 1;
      result = registered;
      break;
    }
    case 'floor-landmarks': {
      if (args.length !== 1 || Object.keys(values).length) throw new Error('floor-landmarks <samples.json>');
      result = await floorLandmarks(args[0]);
      break;
    }
    case 'floor-ocr': {
      if (args.length !== 1 || Object.keys(values).some(key => key !== 'multiscale')) throw new Error('floor-ocr <ocr.json> [--multiscale]');
      result = await floorOcr(args[0], undefined, { multiscale: values.multiscale });
      break;
    }
    case 'floor-ocr-score': {
      if (args.length !== 3 || Object.keys(values).length) throw new Error('floor-ocr-score <ocr.json> <truth.json> <ocr-report.json>');
      result = await floorOcrScore(args[0], args[1], args[2]);
      break;
    }
    case 'floor-entrances-score': {
      if ((args.length !== 3 && args.length !== 4) || Object.keys(values).length) throw new Error('floor-entrances-score <ocr.json> <entrance-truth.json> <ocr-report.json> [entrances.json]');
      result = await floorEntrancesScore(args[0], args[1], args[2], args[3]);
      break;
    }
    case 'floor-shops-batch': {
      if (args.length !== 1 || Object.keys(values).length) throw new Error('floor-shops-batch <batch.json>');
      result = await floorShopsBatch(args[0]);
      break;
    }
    case 'floor-shops-diff': {
      if (args.length !== 2 || Object.keys(values).length) throw new Error('floor-shops-diff <before-dir> <after-dir>');
      result = await floorShopsDiff(args[0], args[1]);
      break;
    }
    case 'floor-shops-score': {
      if ((args.length !== 4 && args.length !== 5) || Object.keys(values).length) throw new Error('floor-shops-score <ocr.json> <ocr-report.json> <space.json> <shop-truth.json> [shop-output-dir]');
      result = await floorShopsScore(args[0], args[1], args[2], args[3], args[4]);
      break;
    }
    case 'floor-shops': {
      if (args.length !== 3 || Object.keys(values).some(key => key !== 'viewer')) throw new Error('floor-shops <ocr.json> <ocr-report.json> <space.json> [--viewer]');
      result = await floorShops(args[0], args[1], args[2], values.viewer);
      break;
    }
    case 'floor-entrances': {
      if (args.length !== 2 || Object.keys(values).length) throw new Error('floor-entrances <ocr.json> <ocr-report.json>');
      result = await floorEntrances(args[0], args[1]);
      break;
    }
    case 'floor-regions-classify': {
      if (args.length !== 2 || Object.keys(values).length) throw new Error('floor-regions-classify <ocr.json> <ocr-report.json>');
      result = await floorRegionsClassify(args[0], args[1]);
      break;
    }
    case 'floor-regions-score': {
      if ((args.length !== 3 && args.length !== 4) || Object.keys(values).length) throw new Error('floor-regions-score <ocr.json> <region-truth.json> <ocr-report.json> [region-candidates.json|region-classes.json]');
      result = await floorRegionsScore(args[0], args[1], args[2], args[3]);
      break;
    }
    case 'floor-regions': {
      if (args.length !== 2 || Object.keys(values).length) throw new Error('floor-regions <ocr.json> <ocr-report.json>');
      result = await floorRegions(args[0], args[1]);
      break;
    }
    case 'sources': result=loadSources();break;
    case 'acquire': {
      const ids=values.all?loadSources().map(s=>s.source_id):args;if(!ids.length)throw new Error('Provide source IDs or --all');
      const acquired=await acquireSources(ids,{offline:values.offline});
      result=acquired.map(({source_id,ok,record,error})=>({source_id,ok,record,error}));
      process.exitCode=acquisitionExitCode(acquired);break;
    }
    case 'inspect-citygml':{const inv=await inspectCityGml(requireArg(0));result={source_id:inv.source_id,source_sha256:inv.source_sha256,totals:inv.totals,report:`docs/gis/inventory/${inv.source_id}.inventory.json`};break;}
    case 'frame-from-envelope': result=await frameFromEnvelope(requireArg(0),requireArg(1));break;
    case 'station-frame': result=await createStationEnuFrame(requireArg(0),args[1],values.vertical!==undefined?{verticalMode:values.vertical as StationVerticalMode}:{});break;
    case 'context-glb': {
      const radius=values.radius===undefined?undefined:Number(values.radius);
      if(radius!==undefined&&(!Number.isFinite(radius)||radius<=0))throw new Error('--radius must be a positive number of metres');
      const exitRadius=values['exit-radius']===undefined?undefined:Number(values['exit-radius']);
      if(exitRadius!==undefined&&(!Number.isFinite(exitRadius)||exitRadius<0))throw new Error('--exit-radius must be a non-negative number of metres (0 disables the exit discs)');
      if(values.variant!==undefined&&values.variant!=='high'&&values.variant!=='low')throw new Error('--variant must be high or low');
      result=await contextGlb(requireArg(0),{...(radius!==undefined?{radiusM:radius}:{}),...(exitRadius!==undefined?{exitRadiusM:exitRadius}:{}),...(values.merge!==undefined?{merge:values.merge}:{}),...(values.variant!==undefined?{variant:values.variant}:{}),...(values.kinds!==undefined?{kinds:values.kinds}:{}),...(values.sources?{sourceIds:values.sources.split(',').filter(Boolean)}:{})});break;
    }
    case 'context-overlay': {
      const radius=values.radius===undefined?undefined:Number(values.radius);
      if(radius!==undefined&&(!Number.isFinite(radius)||radius<=0))throw new Error('--radius must be a positive number of metres');
      const exitRadius=values['exit-radius']===undefined?undefined:Number(values['exit-radius']);
      if(exitRadius!==undefined&&(!Number.isFinite(exitRadius)||exitRadius<0))throw new Error('--exit-radius must be a non-negative number of metres (0 disables the exit discs)');
      const clipArg=values['clip-radius'];
      const clipRadius=clipArg===undefined?undefined:clipArg==='none'?0:Number(clipArg);
      if(clipRadius!==undefined&&(!Number.isFinite(clipRadius)||clipRadius<0))throw new Error('--clip-radius must be a non-negative number of metres, 0 or none (disables clipping)');
      if(values.kinds!==undefined)parseOverlayKinds(values.kinds);
      if(values.merge!==undefined||values.variant!==undefined||values.sources!==undefined)throw new Error('context-overlay takes only --radius, --exit-radius, --kinds, --clip-radius and --no-glb');
      result=await contextOverlay(requireArg(0),{...(radius!==undefined?{radiusM:radius}:{}),...(clipRadius!==undefined?{clipRadiusM:clipRadius}:{}),...(exitRadius!==undefined?{exitRadiusM:exitRadius}:{}),...(values.kinds!==undefined?{kinds:values.kinds}:{}),...(values['no-glb']?{glb:false}:{})});break;
    }
    case 'context-landmarks': {
      const radius=values.radius===undefined?undefined:Number(values.radius);
      if(radius!==undefined&&(!Number.isFinite(radius)||radius<=0))throw new Error('--radius must be a positive number of metres');
      if(values.merge!==undefined||values.variant!==undefined||values.sources!==undefined||values.kinds!==undefined||values['exit-radius']!==undefined||values['clip-radius']!==undefined)throw new Error('context-landmarks takes only --radius');
      result=await contextLandmarks(requireArg(0),{...(radius!==undefined?{radiusM:radius}:{})});break;
    }
    case 'osm-coverage': result=await osmCoverage(requireArg(0));break;
    case 'crs-roundtrip': result=await crsRoundtrip(requireArg(0));break;
    case 'citygml-to-glb': {
      if(!values.frame)throw new Error('--frame is required');
      const bbox=values['bbox-local']===undefined?undefined:parseBboxLocal(values['bbox-local']);
      result=await citygmlToGlb(requireArg(0),values.frame,{...(values.ids?{ids:values.ids.split(',')}:{ }),...(bbox?{bboxLocal:bbox as [number,number,number,number]}:{}),...(values['max-polygons']?{maxPolygons:Number(values['max-polygons'])}:{})});break;
    }
    case 's03-transform-check': {
      if(args.length || Object.keys(values).length)throw new Error('s03-transform-check takes no arguments or options');
      result=await s03TransformCheck();break;
    }
    case 's03-positions': {
      if(args.length || Object.keys(values).length)throw new Error('s03-positions takes no arguments or options');
      result=await s03Positions();break;
    }
    case 's03-paths': {
      // The CRS is an explicit input with the default UNKNOWN; any other option is refused rather than ignored.
      const extra=Object.keys(values).filter(key=>key!=='crs');
      if(args.length||extra.length)throw new Error('s03-paths takes no arguments and only the --crs option');
      result=await s03Paths({crs:values.crs??CRS_UNKNOWN});break;
    }
    case 's03-nav-graph': {
      if(args.length || Object.keys(values).length)throw new Error('s03-nav-graph takes no arguments or options');
      result=await s03NavGraph();break;
    }
    case 's03-nav-graph-route': {
      if(args.length)throw new Error('s03-nav-graph-route takes no positional arguments: pass --run <run_id> [--from <poi_id> --to <poi_id>]');
      if(!values.run)throw new Error('--run <run_id> is required');
      result=await s03NavGraphRoute({ run: values.run, heldDiagnostic: values['held-diagnostic'] === true, from: values.from, to: values.to });break;
    }
    case 's03-private-seam': {
      if(args.length)throw new Error('s03-private-seam takes no positional arguments');
      if(!values.run || !values.out)throw new Error('--run <run_id> and --out <file> are required');
      result=await s03PrivateSeam({ run: values.run, out: values.out, privateTier: values['private-tier'] === true, drape: values.drape === true });break;
    }
    case 's03-levels': {
      if(args.length)throw new Error('s03-levels takes no positional arguments');
      const extra=Object.keys(values).filter(key=>key!=='out'&&key!=='private-tier');
      if(extra.length)throw new Error(`s03-levels takes only --out <file> and --private-tier; unexpected ${extra.join(', ')}`);
      if(!values.out)throw new Error('--out <file> is required');
      result=await s03Levels({ out: values.out, privateTier: values['private-tier'] === true });break;
    }
    case 's03-nav-graph-publish': {
      if(args.length)throw new Error('s03-nav-graph-publish takes no positional arguments: pass --run <run_id> --publish');
      if(!values.run)throw new Error('--run <run_id> is required');
      result=await s03NavGraphPublish({ run: values.run, publish: values.publish === true });break;
    }
    case 'inspect-network':{const report=await inspectNetwork(requireArg(0));result={source_id:args[0],report:`docs/gis/networks/${args[0]}.json`,verification:'UNVERIFIED'};break;}
    case 'inspect-poi': { const report=await inspectPoi(requireArg(0)); result={source_id:report.source_id,member_count:report.members.length,report:`docs/gis/poi/${report.source_id}.json`}; break; }
    case 'check-literals': case 'check-poi-literals': {
      // Read-only leak guard (alias keeps the #128 name): no literal POI or class (b) non-POI source value may appear under docs/gis.
      const allowlist=await loadLiteralAllowlistFile();
      const checked=await checkLiterals(join(docsRoot,'gis'),undefined,allowlist.terms,{structural:allowlist.structural});
      result=checked;
      if(checked.status!=='PASS')process.exitCode=1;break;
    }
    case 'csv-profile': result=await csvProfileCommand(args,values.out);break;
    case 'literals-report': result=await writeLiteralClassification();break;
    case 'scrub-literals': {if(!args.length)throw new Error('Provide paths under docs/gis');const allowlist=await loadLiteralAllowlistFile();result=await scrubLiterals(join(docsRoot,'gis'),args,allowlist.terms,undefined,allowlist.structural);break;}
    case 'inspect-vintages': {
      const report=await inspectVintages();
      const relations=report.comparison.bbox_relations.reduce<Record<string,number>>((counts,row)=>({...counts,[row.relation]:(counts[row.relation]??0)+1}),{});
      result={status:report.status,verification:report.verification,routable:report.routable,rights:report.rights,tool_input_sha256:report.tool_input_sha256,package_sha256:report.package_sha256,
        archives:report.archives.map(a=>({archive:a.archive,total_bytes:a.total_bytes,etag:a.etag,entries:a.total_entry_count,ubld_members:a.members.filter(m=>m.mesh).map(m=>m.name)})),
        selected_members:report.selected_member_records.map(m=>({archive:m.archive,member:m.member,bytes:m.bytes,crc32:m.crc32,sha256:m.sha256})),
        bbox_relations:relations,byte_totals:report.byte_totals,report:'docs/gis/vintages/shinjuku-2023.json'};break;
    }
    case 'rights-report': { const reports=await rightsReport(); result={sources:reports.length,records:reports.reduce((n,r)=>n+r.records.length,0),report:'docs/gis/rights/README.md'}; break; }
    case 'overlap':result=await generateOverlapReports();break;
    case 'gap-packet':result=await gapPacket();break;
    default:throw new Error(`Unknown command: ${command}`);
  }
  console.log(JSON.stringify(result,null,2));
}
main().catch(error=>{console.error(JSON.stringify({status:'FAIL',error:error instanceof Error?error.message:String(error)}));process.exitCode=1;});
