type RecordValue=Record<string,any>;
export function sampleController(controller:RecordValue,source:RecordValue,clips:RecordValue[],
 params:{elapsed:number;variables:{name:string;value:number}[]}):{
 rows:{state:string;clip:string;uuid:string;bound:boolean;weight:number|null}[];
 [k:string]:unknown;
};
