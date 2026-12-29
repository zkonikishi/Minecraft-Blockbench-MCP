// Extract only literal, static names. Never evaluate or return parameters.
export function staticSkill(line){
  return /^mm:\s*([\w.-]+)(?:\s*\{[^\r\n]*\})?$/i.exec(line.trim())?.[1];
}
