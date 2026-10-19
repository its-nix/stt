// Presentation only: original segments remain intact for citations and editing.
export function groupTranscriptTurns(segments){
  const turns=[];
  for(const segment of segments){
    const previous=turns.at(-1);
    if(previous&&segment.speaker&&previous.speaker===segment.speaker&&!segment.overlap&&!previous.overlap){
      previous.segments.push(segment);previous.end=segment.end;
    }else turns.push({speaker:segment.speaker,start:segment.start,end:segment.end,overlap:Boolean(segment.overlap),segments:[segment]});
  }
  return turns;
}
