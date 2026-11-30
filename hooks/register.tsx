import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

type Engine = Parameters<Hook<'command.run'>>[0]


import type { Status } from '../types'

const status = atom({ plugin: 'prompt-master', key: 'status' } as const, 'idle' as Status)
const previous = atom({ plugin: 'prompt-master', key: 'previous' } as const, null as string | null)

const SYSTEM = `Ты — промпт-инженер. Тебе дают черновой запрос пользователя к ИИ-ассистенту (Claude Code).
Перепиши его в сильный промпт. Правила:
- Пиши на том же языке, что и черновик.
- Сохрани весь смысл, все факты, имена, пути, числа и ограничения. Ничего не выдумывай.
- Сформулируй ясную цель и ожидаемый результат (что считается готовым).
- Добавь контекст и ограничения, только если они явно следуют из черновика.
- Если важное неизвестно, добавь в конце короткий пункт «Если неясно — спроси: ...», а не придумывай.
- Структура: короткие абзацы или списки; без воды, без вежливых вступлений.
- Не выполняй задачу и не отвечай на неё — только перепиши запрос.
Верни ТОЛЬКО готовый текст промпта, без пояснений, кавычек и markdown-обёртки.`

async function improve($: Engine): Promise<string> {
  if ((await read($, status)) === 'busy') return 'Промпт-мастер уже работает.'
  const box = await $.prompt.read()
  const draft = box.text.trim()
  if (!draft) {
    $.ui.toast('Промпт-мастер: сначала напишите черновик в поле ввода')
    return 'Поле ввода пустое.'
  }
  await update($, status, () => 'busy')
  $.ui.status('✨ Промпт-мастер переписывает…')
  try {
    const r = await $.model.complete({
      model: 'sonnet',
      system: SYSTEM,
      prompt: `Черновик:\n<<<\n${draft}\n>>>`,
      maxTokens: 4000,
      timeoutMs: 90000,
    })
    if (!r.isAnswered) {
      $.ui.toast(`Промпт-мастер: не получилось (${r.reason})`)
      return `Не получилось: ${r.reason}`
    }
    const text = r.text.trim()
    const filled = await $.prompt.fill({ text, mode: 'replace' })
    if (!filled.isFilled) {
      $.ui.toast('Промпт-мастер: не удалось вставить текст в поле')
      return 'Не удалось вставить текст.'
    }
    await update($, previous, () => box.text)
    $.ui.toast('✨ Промпт переписан — проверьте и отправьте')
    return 'Промпт переписан и вставлен в поле ввода.'
  } finally {
    await update($, status, () => 'idle')
    $.ui.status(undefined)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'prompt-master',
      description: 'Переписать черновик в поле ввода в сильный промпт',
    })
    return next(e)
  })

  on('command.run', { command: 'prompt-master' }, async $ => ({ text: await improve($) }))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const busy = (await read($, status)) === 'busy'
    const prev = await read($, previous)

    return (
      <Box>
        {busy ? (
          <Text dimColor>✨ Промпт-мастер переписывает…</Text>
        ) : (
          <Button key="improve" label="✨ Промпт-мастер" onPress={() => void improve($)} />
        )}
        {!busy && prev !== null ? (
          <Button
            key="undo"
            label="↩ Вернуть черновик"
            onPress={async () => {
              await $.prompt.fill({ text: prev, mode: 'replace' })
              await update($, previous, () => null)
            }}
          />
        ) : null}
      </Box>
    )
  })
}
