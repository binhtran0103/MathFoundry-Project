// Manages the worksheet draft, including its title, problem count, sources, and answer visibility.
// Handles generation, per-problem edits, presentation settings, and serialization for saving or publishing.

import { useRef, useState } from 'react'
import { savedDesignKey } from '../models/library.js'
import { ProblemTemplate, Worksheet } from '../models/worksheet.js'

// Generates twelve problems from the default problem template.
export function defaultWorksheet() {
  return Worksheet.generate(new ProblemTemplate(), 12)
}

// Exposes the worksheet preview state and the actions for changing the draft.
export default function useWorksheetGeneratorController(savedDesigns, { setError, toast }) {
  const [worksheet, setWorksheet] = useState(defaultWorksheet)
  const [title, setTitle] = useState(worksheet.template.name)
  const [count, setCount] = useState(12)
  const [answers, setAnswers] = useState(false)
  const copiedWorksheetId = useRef(null)

  // Loads a worksheet and restores its title, problem count, answer visibility, and copy ID.
  // When opening a saved design, gives the primary source its library key and label.
  function loadWorksheet(next, nextTitle, { savedDesign, copiedId, showAnswers = false } = {}) {
    const [primary, ...additional] = next.sources
    setWorksheet(savedDesign ? new Worksheet([
      { ...primary, label: nextTitle, key: savedDesignKey(savedDesign.id) }, ...additional,
    ], next.problems) : next)
    setTitle(nextTitle)
    setCount(next.problems.length)
    setAnswers(showAnswers)
    copiedWorksheetId.current = copiedId ?? null
  }

  // Loads a newly generated worksheet, clears the copy ID, and retains the current count and answer setting.
  function replaceWithGeneratedWorksheet(next, nextTitle) {
    setWorksheet(next)
    setTitle(nextTitle)
    copiedWorksheetId.current = null
  }

  // Serializes the worksheet or its primary design for saving or publishing.
  // Library saves honor pending count changes and reuse a catalog copy's ID for worksheets.
  function createWorksheetItem(title, kind, publishing) {
    let next = worksheet
    if (kind === 'Problem design' && worksheet.sources.length > 1) {
      next = Worksheet.generate(worksheet.template, count, worksheet.layout)
    } else if (!publishing && worksheet.problems.length !== count) {
      next = worksheet.regenerate(count)
    }
    const item = next.toItem({ title, kind })
    if (kind === 'Worksheet') {
      item.showAnswers = answers
      if (!publishing && copiedWorksheetId.current) item.id = copiedWorksheetId.current
    }
    return item
  }

  // Clears the catalog copy ID after the worksheet is saved to the library.
  function markWorksheetSaved() {
    copiedWorksheetId.current = null
  }

  // Applies presentation settings to the primary worksheet template while retaining the generated problems.
  function setWorksheetPresentation(patch) {
    setWorksheet(current => current.withPresentation(current.template.with(patch)))
  }

  const sourceOptions = savedDesigns
    .map(item => ({ key: savedDesignKey(item.id), label: item.title || item.name, item }))
    .filter(option => !worksheet.sources.some(source => source.key === option.key))

  // Regenerates problems by cycling through the updated sources and retains the worksheet's grade, tags, and operand font.
  function applyWorksheetSources(sources) {
    const { grade, tags, operandFont } = worksheet.template
    const next = Worksheet.generateFromSources(sources, count)
    setWorksheet(next.withPresentation(next.template.with({ grade, tags, operandFont })))
    setError('')
  }

  // Adds an available saved design and regenerates the worksheet, up to 30 sources.
  function addWorksheetSource(key) {
    const option = sourceOptions.find(option => option.key === key)
    if (!option || worksheet.sources.length >= 30) return
    try {
      const source = Worksheet.fromItem(option.item).sources[0]
      applyWorksheetSources([...worksheet.sources, { ...source, key, label: option.label }])
    } catch (error) {
      setError(error.message)
    }
  }

  // Removes a design and regenerates the worksheet while keeping at least one source.
  function removeWorksheetSource(index) {
    if (worksheet.sources.length === 1) return
    try {
      applyWorksheetSources(worksheet.sources.filter((_, position) => position !== index))
    } catch (error) {
      setError(error.message)
    }
  }

  // Generates a replacement for one problem when its assigned source changes.
  function changeProblemSource(index, sourceIndex) {
    try {
      setWorksheet(worksheet.changeProblemSource(index, sourceIndex))
      setError('')
    } catch (error) {
      setError(error.message)
    }
  }

  // Regenerates the requested number of problems and preserves source assignments for existing slots.
  function regenerateWorksheet() {
    try {
      setWorksheet(worksheet.regenerate(count))
      setError('')
      toast('Worksheet created from your problem layout.')
    } catch (error) {
      setError(error.message)
    }
  }

  // Edits or rerolls one operand and recalculates the problem's answer.
  function changeOperand(index, name, value) {
    try {
      setWorksheet(worksheet.changeOperand(index, name, value))
      setError('')
    } catch (error) {
      setError(error.message)
    }
  }

  return {
    title, setTitle, count, setCount, problems: worksheet.problems, worksheetTemplate: worksheet.template,
    worksheetSources: worksheet.sources, sourceOptions, answers, setAnswers,
    answerKey: answers ? worksheet.answerKey : null,
    setWorksheetPresentation, addWorksheetSource, removeWorksheetSource, changeProblemSource, regenerateWorksheet,
    changeOperand, loadWorksheet, replaceWithGeneratedWorksheet, createWorksheetItem, markWorksheetSaved,
  }
}
