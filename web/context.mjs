export function chooseFile(input, settings) {
  const { query } = input
  const files = [...input.files]
  function words(text) {
    return new Set((settings.fold ? text.toLowerCase() : text).split(/[^a-zA-Z0-9]+/).filter(Boolean))
  }
  const tokens = words(query)
  const hits = (text) => [...words(text)].filter((x) => tokens.has(x)).length
  const rank = (doc) => hits(doc.body) + settings.pathWeight * hits(doc.path)
  files.sort((a, b) => rank(b) - rank(a))
  return files[0].path
}
