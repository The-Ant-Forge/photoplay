export type UnlockResult = 'unlocked' | 'wrong' | 'unreachable'
export type UnlockChoice = 'unlocked' | 'own-folder' | 'cancelled'

const MESSAGES = {
  wrong: "That password didn't work. Please try again.",
  unreachable: 'The photos could not be reached. Check your connection and try again.',
}

/** Asks for the family password until it works or the person would rather use their own photos. */
export function askPassword(root: HTMLElement, tryIt: (password: string) => Promise<UnlockResult>): Promise<UnlockChoice> {
  const dialog = document.createElement('dialog')
  dialog.className = 'unlock'
  dialog.setAttribute('aria-labelledby', 'unlock-title')
  dialog.innerHTML = `
    <form>
      <h1 id="unlock-title">Family photos</h1>
      <label for="unlock-password">Password</label>
      <div class="row">
        <input id="unlock-password" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" required>
        <button type="button" data-show aria-pressed="false">Show</button>
      </div>
      <p role="alert"></p>
      <div class="row">
        <button type="submit" class="main">Unlock</button>
        <button type="button" data-own>Use my own photos</button>
      </div>
    </form>`
  root.append(dialog)
  const find = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!
  const input = find<HTMLInputElement>('input')
  const submit = find<HTMLButtonElement>('.main')
  const alert = find('[role=alert]')

  return new Promise((resolve) => {
    const finish = (result: UnlockChoice) => {
      dialog.remove()
      resolve(result)
    }
    find('[data-show]').onclick = (e) => {
      const shown = input.type === 'password'
      input.type = shown ? 'text' : 'password'
      const button = e.currentTarget as HTMLElement
      button.textContent = shown ? 'Hide' : 'Show'
      button.setAttribute('aria-pressed', String(shown))
    }
    find('[data-own]').onclick = () => finish('own-folder')
    dialog.oncancel = () => finish('cancelled')
    find('form').onsubmit = async (e) => {
      e.preventDefault()
      submit.disabled = true
      submit.textContent = 'Unlocking'
      alert.textContent = ''
      const result = await tryIt(input.value)
      if (result === 'unlocked') return finish('unlocked')
      alert.textContent = MESSAGES[result]
      submit.disabled = false
      submit.textContent = 'Unlock'
      input.focus()
    }
    dialog.showModal()
    input.focus()
  })
}
