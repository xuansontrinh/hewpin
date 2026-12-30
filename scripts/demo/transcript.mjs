export function transcript({ command, scenes }) {
  const { misfire, reminders, plan, locked, fresh, payoff } = scenes;
  const heading = ({ startMs, name }) => `${(startMs / 1000).toFixed(2)}s · ${name}`;
  const decision = plan.decision.join(' · ');
  return `Hewpin · A fictional demonstration

${heading(misfire)}
#${misfire.channel} · ${misfire.manager}: ${misfire.greeting}
You type “${misfire.message}” and press Enter. It sends.
${misfire.caption} ${misfire.manager} is typing…

${heading(reminders)}
${reminders.caption}:
${reminders.messages.map(({ text }) => `  ${text}`).join('\n')}
${reminders.question.replaceAll('\n', ' ')} ${reminders.emphasis}

${heading(plan)}
${command} ${plan.task}
${plan.caption} ${plan.question}
${plan.options[0]} or ${plan.options[1]}? You choose the latter.
${plan.saved} ${decision}

${heading(locked)}
${locked.failure} · Expected: ${locked.expected}. Received: ${locked.actual}.
${locked.problem} ${locked.caption}
${locked.blocked} · ${locked.instruction}
${locked.success} · ${locked.result} ${locked.fixed}

${heading(fresh)}
${fresh.again} You start to type “${fresh.recap}”
You erase it and run ${command} instead.
${fresh.title} · ${decision}
${fresh.progress} ${fresh.next}
${fresh.caption}

${heading(payoff)}
Enter starts a second line. Ctrl+Enter sends both together:
  ${misfire.message}
  ${payoff.secondLine}
Someone reacts with a pair of eyes.

Hewpin · ${payoff.caption} ${payoff.accent}
`;
}
