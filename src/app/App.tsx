import { MetaChatProvider } from "../features/metachat/MetaChatProvider";
import { StoryEngineProvider } from "./providers/StoryEngineProvider";
import { ChangelogProvider } from "./versioning/ChangelogContext";
import { ThemeProvider } from "./theming/ThemeContext";
import { AppBootstrap } from "./bootstrap/AppBootstrap";
import { CloudSyncScheduler } from "../lib/sync/CloudSyncScheduler";
import { CharacterTagScheduler } from "../lib/CharacterTagScheduler";

export function App() {
  return (
    <ThemeProvider>
      <StoryEngineProvider>
        <CloudSyncScheduler />
        <CharacterTagScheduler />
        <MetaChatProvider>
          <ChangelogProvider>
            <AppBootstrap />
          </ChangelogProvider>
        </MetaChatProvider>
      </StoryEngineProvider>
    </ThemeProvider>
  );
}
