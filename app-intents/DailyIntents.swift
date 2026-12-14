import AppIntents
internal import ExpoAppIntents

// Siri, Shortcuts and the Action button. Both actions open Daily: the task is saved on the regular
// add screen (date parsing, the early-reminder question, the clash check), so Siri never reports a
// task as saved before it really is. JavaScript side: src/features/intents/host.tsx.
// Dispatch names and parameter keys must match that file.

struct AddTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Add Task"
  static let description = IntentDescription("Opens Daily with the task text filled in.")
  static let openAppWhenRun = true

  @Parameter(title: "Task", requestValueDialog: "What should I add?")
  var text: String

  @MainActor
  func perform() async throws -> some IntentResult {
    await AppIntentDispatcher.shared.dispatch(
      name: "addTask",
      params: ["text": .string(text)]
    )
    return .result()
  }
}

struct DictateTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Dictate Task"
  static let description = IntentDescription("Opens Daily and starts listening, ready for the Action button.")
  static let openAppWhenRun = true

  @MainActor
  func perform() async throws -> some IntentResult {
    await AppIntentDispatcher.shared.dispatch(name: "dictateTask")
    return .result()
  }
}

struct DailyShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AddTaskIntent(),
      phrases: [
        "Add a task in \(.applicationName)",
        "New task in \(.applicationName)",
        "Remind me in \(.applicationName)",
      ],
      shortTitle: "Add Task",
      systemImageName: "plus.circle"
    )
    AppShortcut(
      intent: DictateTaskIntent(),
      phrases: [
        "Dictate a task in \(.applicationName)",
        "Dictate in \(.applicationName)",
      ],
      shortTitle: "Dictate Task",
      systemImageName: "mic.fill"
    )
  }
}
