import { Globe, Monitor, Moon, Sparkles, Sun, Type, Calendar } from "lucide-react";
import { motion } from "motion/react";
import { useI18n } from "../../lib/i18n";
import type { LanguageCode } from "../../stores/languageStore";
import { useThemeStore } from "@/stores/themeStore";
import { Switch } from "@/components/ui/switch";
import { InlineAccordionRow } from "@/components/ui/craft-primitives";

type ThemeMode = "light" | "dark" | "system";

interface Props {
  theme: ThemeMode;
  language: LanguageCode;
  onThemeChange: (theme: ThemeMode) => void;
  onLanguageChange: (language: LanguageCode) => void | Promise<void>;
}

export function AppearanceSettingsPanel({
  theme,
  language,
  onThemeChange,
  onLanguageChange,
}: Props) {
  const { reduceMotion, setReduceMotion, fontScale, setFontScale } =
    useThemeStore();
  const { copy } = useI18n();

  const isEn = language === "en";
  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  const formattedSampleDate = isEn ? "12/15/2026" : "2026/12/15";

  return (
    <div className="flex flex-col gap-4">
      <div className="craft-card overflow-hidden">
        <div className="border-b border-border/60 px-5 py-4">
          <motion.h3
            key={`heading-${language}`}
            initial={{ opacity: 0, x: 5 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="text-base font-semibold tracking-tight text-foreground"
          >
            {isEn ? "Appearance & Language" : "外观与语言"}
          </motion.h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {isEn
              ? "Changes take effect immediately across this desktop workspace."
              : "调整后即时生效，无需跳转或重启桌面端。"}
          </p>
        </div>

        <div className="divide-y divide-border/50 py-1.5">
          <InlineAccordionRow
            icon={Globe}
            label={copy.language.title}
            value={language}
            options={[
              {
                value: "zh-CN",
                label: copy.language.chinese,
                description: "简体中文界面与日期格式",
              },
              {
                value: "en",
                label: copy.language.english,
                description: "English interface and locale",
              },
            ]}
            onChange={(next) => void onLanguageChange(next)}
          />

          <InlineAccordionRow
            icon={ThemeIcon}
            label={copy.theme.title}
            value={theme}
            options={[
              { value: "light", label: copy.theme.light },
              { value: "dark", label: copy.theme.dark },
              { value: "system", label: copy.theme.system },
            ]}
            onChange={onThemeChange}
          />

          <InlineAccordionRow
            icon={Type}
            label={isEn ? "Reading font size" : "阅读字号"}
            value={fontScale}
            options={[
              { value: "normal", label: isEn ? "Standard" : "标准" },
              { value: "large", label: isEn ? "Large" : "较大" },
            ]}
            onChange={setFontScale}
          />

          <div className="px-2 py-1.5">
            <div className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[hsl(var(--surface-hover))]">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary/90 text-foreground/80">
                <Sparkles className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="reduce-motion"
                  className="block cursor-pointer text-sm font-medium text-foreground"
                >
                  {isEn ? "Reduce motion" : "减少动态效果"}
                </label>
                <p className="text-xs text-muted-foreground">
                  {isEn
                    ? "Also honors system reduced-motion preference."
                    : "系统开启减弱动态效果时也会自动停用位移与循环动画。"}
                </p>
              </div>
              <Switch
                id="reduce-motion"
                checked={reduceMotion}
                onCheckedChange={setReduceMotion}
              />
            </div>
          </div>

          <div className="px-2 py-1.5">
            <div className="flex items-center gap-3 rounded-xl px-2.5 py-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary/90 text-foreground/80">
                <Calendar className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
                {isEn ? "Date format" : "日期格式"}
              </span>
              <motion.span
                key={formattedSampleDate}
                initial={{ opacity: 0, x: 5 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="text-xs tabular-nums text-muted-foreground"
              >
                {formattedSampleDate}
              </motion.span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
