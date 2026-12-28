import { City } from "phosphor-react-native";
import { holiday as copy } from "@/copy/holiday";
import type { HolidayCardFacts } from "@/model/editions";
import { formatDayRange } from "@/model/eventTime";
import { LitBadge } from "@/ui/LitBadge";
import { Slip } from "./EditionCard";

/** What is on in the city over a long holiday break. Unlike the picks nobody chose these by hand, so the mark does not sign it. */
export function HolidayCard({ holiday, onPress }: { holiday: HolidayCardFacts; onPress: (slug: string) => void }) {
  const title = copy.title(holiday.name);
  const body = copy.body(holiday.count, formatDayRange(holiday.from, holiday.to));
  return (
    <Slip
      title={title}
      line={body}
      label={copy.cardLabel(title, body)}
      sign={<LitBadge icon={City} />}
      onPress={() => onPress(holiday.slug)}
      testID="home-holiday"
    />
  );
}
