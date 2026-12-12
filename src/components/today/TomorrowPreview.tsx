import { Sunrise } from "lucide-react";
import { getNwsForecast } from "@/lib/integrations/nws";
import { FREDERICK_CENTER } from "@/lib/geo";
import { isTomorrowPreviewTime, tomorrowDaytimeForecast } from "@/lib/today/tomorrow";

/** The scoped event is already in the main agenda. Keep only the late forecast here. */
export default async function TomorrowPreview({ now }: { now: Date }) {
  if (!isTomorrowPreviewTime(now)) return null;
  const forecast = await getNwsForecast(FREDERICK_CENTER).catch(() => null);
  const wx = tomorrowDaytimeForecast(forecast, now);
  if (!wx) return null;
  return (
    <p data-today-plan-rest-content className="mt-4 flex items-center gap-2 text-sm">
      <Sunrise size={18} aria-hidden />
      Tomorrow’s high is {wx.temp}°{wx.shortForecast ? `, with ${wx.shortForecast.toLowerCase()}` : ""}.
    </p>
  );
}
