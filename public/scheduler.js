const form = document.querySelector('#schedule');
const feedback = document.querySelector('#feedback');
const historyStatus = document.querySelector('#history-status');
const list = document.querySelector('#calls');
const submit = form.querySelector('button');
const currentZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const zones = new Set([currentZone, 'UTC', ...Intl.supportedValuesOf('timeZone')]);
for (const zone of zones) form.elements.zone.add(new Option(zone, zone));
form.elements.zone.value = currentZone;

const repeatUnit = form.elements.repeatUnit;
const repeatEvery = form.elements.repeatEvery;
repeatUnit.addEventListener('change', () => {
  const unit = repeatUnit.value;
  document.querySelector('#repeat-interval').hidden = !unit;
  document.querySelector('#repeat-label').textContent = `Repeat every (${unit})`;
  repeatEvery.disabled = !unit;
});

const statuses = {
  scheduled: 'Scheduled', sending: 'Dispatch pending', sent: 'Sent to Twilio',
  expired: 'Missed scheduled time', rejected: 'Call rejected', unconfirmed: 'Dispatch unconfirmed',
  cancelled: 'Cancelled', simulated: 'Simulated call completed',
};

let previousCalls;
async function loadCalls() {
  try {
    const response = await fetch('/api/calls');
    if (!response.ok) throw new Error();
    const calls = await response.json();
    const snapshot = JSON.stringify(calls);
    if (snapshot === previousCalls) return;
    previousCalls = snapshot;
    list.replaceChildren(...calls.map(call => {
      const item = document.createElement('li');
      const number = document.createElement('strong');
      number.textContent = call.name || call.recipient;
      if (call.name) {
        const recipient = document.createElement('span');
        recipient.textContent = call.recipient;
        item.append(number, recipient);
      } else {
        item.append(number);
      }
      if (call.purpose) {
        const purpose = document.createElement('span');
        purpose.textContent = call.purpose;
        item.append(purpose);
      }
      if (call.repeat_unit) {
        const recurrence = document.createElement('span');
        const unit = call.repeat_every === 1 ? call.repeat_unit.slice(0, -1) : call.repeat_unit;
        recurrence.textContent = call.repeat_every === 1 ? `Every ${unit}` : `Every ${call.repeat_every} ${unit}`;
        item.append(recurrence);
      }
      const detail = document.createElement('span');
      const date = new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium', timeStyle: 'short', timeZone: call.zone,
      }).format(call.due);
      detail.textContent = `${date} (${call.zone}) · ${statuses[call.status]}`;
      item.append(detail);
      if (call.status === 'scheduled') {
        const button = document.createElement('button');
        button.textContent = call.repeat_unit ? 'Stop repeating' : 'Cancel call';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            const result = await fetch('/api/calls/' + call.id, { method: 'DELETE', headers: { 'X-Scheduler': '1' } });
            feedback.textContent = result.ok ? (call.repeat_unit ? 'Repeating calls stopped.' : 'Call cancelled.') : 'This call could not be cancelled. It may have started.';
            await loadCalls();
          } catch {
            feedback.textContent = 'Could not cancel the call. Check your connection and try again.';
            button.disabled = false;
          }
        });
        item.append(button);
      }
      return item;
    }));
    historyStatus.textContent = calls.length ? '' : 'Scheduled calls will appear here.';
  } catch {
    previousCalls = undefined;
    historyStatus.textContent = 'Could not load your calls. Refresh the page to try again.';
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  feedback.textContent = '';
  submit.disabled = true;
  try {
    const fields = Object.fromEntries(new FormData(form));
    fields.recipient = fields.recipient.trim();
    const result = await fetch('/api/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    });
    const payload = await result.json();
    if (!result.ok) {
      feedback.textContent = payload.error ?? 'Could not schedule this call.';
      return;
    }
    feedback.textContent = 'Call scheduled.';
    await loadCalls();
  } catch {
    feedback.textContent = 'Could not confirm the schedule. Check Your calls before trying again.';
  } finally {
    submit.disabled = false;
  }
});

fetch('/api/mode').then(response => response.json()).then(({ demo }) => {
  document.querySelector(demo ? '#demo-mode' : '#live-mode').hidden = false;
}).catch(() => {});
loadCalls();
setInterval(loadCalls, 3000);
