import { normalizeAnswer } from './score.js';

const DAY_MS=24*60*60*1000;
const REVIEW_INTERVALS=[1,3,7,14,30];
const MIN_MASTERY_SPAN_MS=DAY_MS;

export function mistakeIdFor(examId, questionId) {
  return `mistake:${encodeURIComponent(String(examId))}:${encodeURIComponent(String(questionId))}`;
}

function copy(value) {
  if(value===undefined)return undefined;
  return structuredClone(value);
}

function sameAnswer(left,right,config) {
  if(Array.isArray(left))return left.some(value=>sameAnswer(value,right,config));
  return normalizeAnswer(left,config)===normalizeAnswer(right,config);
}

function answerAlternatives(question) {
  const accepted=question.acceptedAnswers??(question.answer!==undefined?[question.answer]:[]);
  return accepted.every(Array.isArray)?accepted:[accepted];
}

export function incorrectAnswerFields(question, response) {
  if(!Array.isArray(response))return [];
  const variants=answerAlternatives(question).filter(variant=>variant.length);
  if(!variants.length)return [];
  const config=question.marking?.normalization||{};
  const unordered=question.type==='multiple-select'||question.marking?.arrayOrder==='ignore';
  const diagnostics=variants.map(expected=>{
    if(unordered){
      const remaining=[...expected];const extras=[];
      for(const submitted of response){const index=remaining.findIndex(value=>sameAnswer(value,submitted,config));if(index>=0)remaining.splice(index,1);else extras.push(submitted);}
      return {expected,missing:remaining,extras,errors:remaining.length+extras.length};
    }
    const fields=[];
    for(let index=0;index<Math.max(expected.length,response.length);index++){
      const submitted=response[index];const hasExpected=index<expected.length;
      if(hasExpected&&!sameAnswer(expected[index],submitted,config))fields.push({index:index+1,submitted:copy(submitted),accepted:copy(expected[index]),reason:submitted===undefined||submitted===''?'missing':'incorrect'});
      else if(!hasExpected&&submitted!==undefined&&submitted!=='')fields.push({index:index+1,submitted:copy(submitted),accepted:[],reason:'unexpected'});
    }
    return {expected,fields,errors:fields.length};
  }).sort((left,right)=>left.errors-right.errors);
  const best=diagnostics[0];
  if(unordered){
    return [
      ...best.missing.map(value=>({field:'missing-selection',submitted:null,accepted:copy(value),reason:'missing'})),
      ...best.extras.map(value=>({field:'unexpected-selection',submitted:copy(value),accepted:[],reason:'incorrect'}))
    ];
  }
  return best.fields;
}

export function makeMistakeEvent({ attempt, result, row, exam, at=attempt?.finishedAt||Date.now() }) {
  if(!attempt?.id||!row?.examId||!row?.question?.id||result?.earned===null||result?.earned===undefined)return null;
  const isRevision=attempt.kind==='revision';
  const isIncorrect=Number(result.earned)<Number(result.max);
  if(isRevision&&!row.mistakeId)return null;
  if(!isRevision&&!isIncorrect)return null;
  if(isRevision&&!isIncorrect&&result.status!=='correct')return null;

  const question=row.question;
  const id=mistakeIdFor(row.examId,question.id);
  const eventType=isRevision?(isIncorrect?'revision-error':'revision-correct'):'error';
  const submitted=copy(attempt.answers?.[result.key||row.key||`${row.examId}::${question.id}`]);
  const context={
    exam:{id:exam?.id||row.examId,title:exam?.title||row.examTitle||'Examination unavailable',year:exam?.year??null,source:exam?.source||'',issuingAuthority:exam?.issuingAuthority||exam?.institution||exam?.province||''},
    section:copy(row.section||{}),
    task:copy(row.task||{}),
    question:copy(question)
  };
  const documentId=question.sourceDocumentId||row.task?.sourceDocumentId||row.section?.sourceDocumentId||exam?.sourceDocumentId||exam?.sourceDocumentIds?.[0]||null;
  return {
    id:`mistake-event:${attempt.id}:${encodeURIComponent(row.examId)}:${encodeURIComponent(question.id)}`,
    mistakeId:row.mistakeId||id,
    examId:row.examId,
    questionId:question.id,
    attemptId:attempt.id,
    attemptKind:attempt.kind,
    revisionSessionId:isRevision?(attempt.revisionSessionId||attempt.id):null,
    eventType,
    resultStatus:result.status,
    submittedAnswer:submitted,
    acceptedAnswers:copy(question.acceptedAnswers??(question.answer!==undefined?[question.answer]:[])),
    explanation:question.explanation||'',
    earned:Number(result.earned),
    max:Number(result.max),
    fieldErrors:isIncorrect?incorrectAnswerFields(question,submitted):[],
    createdAt:at,
    source:{ examTitle:exam?.title||row.examTitle||'Examination unavailable',year:exam?.year??null,skill:row.section?.skill||'other',sectionId:row.section?.id||'',sectionTitle:row.section?.title||'',taskId:row.task?.id||'',taskTitle:row.task?.title||'',questionNumber:question.number??null,questionType:question.type,documentId,page:Number(question.sourcePage||row.task?.pageStart||row.section?.pageStart)||null },
    context
  };
}

function baseMistake(event) {
  return {
    id:event.mistakeId,
    examId:event.examId,
    questionId:event.questionId,
    originalAttemptId:event.attemptId,
    source:copy(event.source),
    context:copy(event.context),
    skill:event.source?.skill||'other',
    questionType:event.source?.questionType||'custom',
    status:'urgent',
    errorCount:0,
    successfulRevisionCount:0,
    successfulSessionIds:[],
    firstErrorAt:event.createdAt,
    lastErrorAt:null,
    lastReviewedAt:null,
    lastReviewResult:null,
    nextReviewAt:null,
    firstErrorAnswer:copy(event.submittedAnswer),
    lastSubmittedAnswer:copy(event.submittedAnswer),
    acceptedAnswers:copy(event.acceptedAnswers),
    explanation:event.explanation,
    maximumMarks:event.max,
    awardedMarks:event.earned,
    lastFieldErrors:copy(event.fieldErrors),
    notes:'',
    masteryCount:0,
    masteredAt:null,
    createdAt:event.createdAt,
    updatedAt:event.createdAt
  };
}

export function applyMistakeEvent(existing,event) {
  const current=existing?copy(existing):baseMistake(event);
  const previousStatus=existing?.status||null;
  const wasDue=existing?.status==='reinforcement'&&Number(existing.nextReviewAt||0)<=event.createdAt;
  const at=event.createdAt;
  const next={...current,updatedAt:at,lastSubmittedAnswer:copy(event.submittedAnswer),awardedMarks:event.earned,maximumMarks:event.max,lastFieldErrors:copy(event.fieldErrors)};
  if(event.eventType==='error'||event.eventType==='revision-error'){
    next.status='urgent';
    next.errorCount=(current.errorCount||0)+1;
    next.lastErrorAt=at;
    next.lastErrorAttemptId=event.attemptId;
    next.lastReviewResult='incorrect';
    next.nextReviewAt=at;
    if(event.eventType==='revision-error')next.lastReviewedAt=at;
    if(event.eventType==='error')next.firstErrorAnswer=copy(current.firstErrorAnswer??event.submittedAnswer);
  } else if(event.eventType==='revision-correct'){
    const count=(current.successfulRevisionCount||0)+1;
    const successfulSessionIds=[...new Set([...(current.successfulSessionIds||[]),event.revisionSessionId||event.attemptId])];
    const firstSuccessAt=current.firstSuccessfulReviewAt||at;
    const shouldMaster=count>=3&&successfulSessionIds.length>=2&&at-firstSuccessAt>=MIN_MASTERY_SPAN_MS;
    next.successfulRevisionCount=count;
    next.successfulSessionIds=successfulSessionIds;
    next.firstSuccessfulReviewAt=firstSuccessAt;
    next.lastSuccessfulReviewAt=at;
    next.lastReviewedAt=at;
    next.lastReviewResult='correct';
    next.status=previousStatus==='urgent'?'reinforcement':previousStatus||'reinforcement';
    if(shouldMaster&&next.status!=='mastered'){
      next.status='mastered';
      next.masteryCount=(current.masteryCount||0)+1;
      next.masteredAt=at;
      next.latestMasteredAt=at;
    }
    const interval=REVIEW_INTERVALS[Math.min(count-1,REVIEW_INTERVALS.length-1)];
    next.nextReviewAt=at+interval*DAY_MS;
  }
  const savedEvent={...event,stateBefore:previousStatus,stateAfter:next.status,wasDue};
  return {mistake:next,event:savedEvent};
}

export function isReviewDue(mistake, now=Date.now()) {
  return !!mistake&&['reinforcement','mastered'].includes(mistake.status)&&Number(mistake.nextReviewAt||0)<=now;
}

export function mistakePriority(mistake, now=Date.now()) {
  if(mistake?.status==='urgent')return Math.max(1,(mistake.errorCount||1)*10);
  if(isReviewDue(mistake,now))return 5+(mistake.errorCount||0);
  return Math.max(0,(mistake?.errorCount||0));
}
