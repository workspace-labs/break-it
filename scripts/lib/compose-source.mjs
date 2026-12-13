// Compose can open files while reading YAML, before it returns the normalized
// model. Restrict ambiguous syntax here and still check the normalized model.
function refuse() {
  throw new Error('Refused: Compose file uses an unsupported file-loading directive or escape.');
}

const commandKey = /^(?:test|command|entrypoint)$/;
const quoted = /"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/y;

export function checkComposeSource(source) {
  if (/\b(?:include|extends|label_file)\b/.test(source)) refuse();
  if (!/[\\!]/.test(source)) return;
  let listIndent;
  for (const line of source.split(/\r\n?|[\n\u0085\u2028\u2029]/)) {
    const indent = line.search(/\S/);
    if (indent === -1 || line[indent] === '#') continue;
    const listItem = listIndent !== undefined && indent > listIndent && /^-\s/.test(line.slice(indent));
    if (!listItem) listIndent = undefined;
    let command = listItem;
    let array = false;
    let start = indent;
    for (let i = indent; i < line.length; i++) {
      const char = line[i];
      if (char === '#' && (i === indent || /\s/.test(line[i - 1]))) break;
      if (char === '\\') refuse();
      const boundary = i === indent || /[\s[\]{},:?-]/.test(line[i - 1]);
      if (boundary && char === '!') refuse();
      // An explicit mapping key or an anchor reused as a key is not
      // guaranteed to be command text, even in a flow sequence.
      if (boundary && (char === '?' || char === '&')) command = false;
      if (boundary && (char === '"' || char === "'")) {
        quoted.lastIndex = i;
        const value = quoted.exec(line)?.[0];
        // A multiline quoted scalar could hide a key on a continuation
        // line that looks like a comment. Don't guess about its meaning.
        if (!value) refuse();
        if (value.includes('\\') && (!command || /^\s*:/.test(line.slice(quoted.lastIndex)))) refuse();
        i = quoted.lastIndex - 1;
        continue;
      }
      // Allow escapes in command text, including healthcheck.test arrays.
      // A new mapping, another key or the end of a list ends this allowance.
      if (char === ':') {
        const key = line.slice(start, i).trim();
        command = commandKey.test(key) || /^["'](?:test|command|entrypoint)["']$/.test(key);
        if (command && /^\s*(?:#.*)?$/.test(line.slice(i + 1))) listIndent = indent;
        start = i + 1;
      } else if (char === '[' && command) array = true;
      else if ('{}]'.includes(char) || (char === ',' && !array)) {
        command = array = false;
        start = i + 1;
      }
    }
  }
}
