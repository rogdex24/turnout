import { NativeTabs } from "expo-router/native-tabs";
import { PlanBar, type PlanBarProps } from "./PlanBar";

/** The plan bar inside the iOS 26 tab bar accessory. The system renders it once per placement and shows the one that fits. */
export function PlanAccessory(props: PlanBarProps) {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  return <PlanBar {...props} placement={placement} />;
}
