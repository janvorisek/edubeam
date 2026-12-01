// Utilities
import { defineStore } from 'pinia';
import { reactive, ref, markRaw, type Ref, watch, Raw, Component, computed, nextTick } from 'vue';

import SVGViewer from '../components/SVGViewer.vue';
// import Results from "../components/Results.vue";
import Settings from '../components/settings/Settings.vue';
import Report from '../components/Report.vue';
import { MouseMode } from '@/mouse';
import { setLocale } from '@/plugins/i18n';
import { openModal } from 'jenesius-vue-modal';
import SettingsModal from '../components/dialogs/Settings.vue';
import { isMobile, readStoredAppSettings, suggestLanguage } from '@/utils';
import {
  createDisplayNumberFormat,
  formatResultAsHTML,
  formatResultAsText,
  type ResultNumberStyle,
} from '@/utils/numberDisplay';
import { fromSI, momentLabel, unitSize, type ForceUnit, type LengthUnit } from '@/utils/unitConversions';
import {
  matchUnitSystem,
  sanitizeUnitChoice,
  suggestBrowserUnitSystem,
  unitSystems,
  type UnitChoice,
  type UnitSystem,
} from '@/utils/unitSystems';
import { angle, axisConvention, axisLetters, vertical } from '@/utils/axisConvention';
import { useProjectStore } from './project';
import { useViewerStore } from './viewer';
import { gridStepAfterUnitChange } from '@/utils/grid';
import { isThemePreference, type ThemePreference } from '@/utils/theme';

export type SettingsTab = 'lang' | 'appearance' | 'controls';

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** Labels on the drawing: two decimals. */
const LABEL_DIGITS: Intl.NumberFormatOptions = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
/** Loads are given, not worked out: written without the zeros results keep (10, 12.5) */
const LOAD_DIGITS: Intl.NumberFormatOptions = { minimumFractionDigits: 0, maximumFractionDigits: 2 };
/** Results span orders of magnitude: significant digits, the exponent written separately. */
const RESULT_DIGITS: Intl.NumberFormatOptions = { maximumSignificantDigits: 5 };

export const useAppStore = defineStore(
  'app',
  () => {
    const inViewerMode = ref(false);

    const drawerOpen = ref(false);
    const rightDrawerOpen = ref(false);

    const bottomBarOpen = ref(!isMobile());
    const bottomBarHeight = ref(226);

    const locale = ref(suggestLanguage());
    /**
     * Whether the language was chosen - from the menu, by a ?lang= link, or by answering the offer of
     * the browser's own language - rather than taken from the browser. Only then is it left alone.
     */
    const languageChosen = ref(false);
    const numberFormatter = ref(createDisplayNumberFormat(locale.value, LABEL_DIGITS));
    const loadFormatter = ref(createDisplayNumberFormat(locale.value, LOAD_DIGITS));
    // Results span orders of magnitude, so their mantissa is written by significant digits and
    // the exponent by the chosen style.
    const numberStyle = ref<ResultNumberStyle>('scientific');
    const resultFormatter = ref(createDisplayNumberFormat(locale.value, RESULT_DIGITS));

    const formatResultHTML = (value: number) => formatResultAsHTML(value, numberStyle.value, resultFormatter.value);
    const formatResultText = (value: number) => formatResultAsText(value, numberStyle.value, resultFormatter.value);

    // A first visit starts in the units of the browser's region. Anyone who has been here before
    // starts from what they saved, so a unit their version did not have yet is derived from the
    // units it did have; the persisted state then restores the rest.
    const stored = readStoredAppSettings();
    const initial: UnitChoice =
      stored === undefined
        ? unitSystems[suggestBrowserUnitSystem()]
        : sanitizeUnitChoice({ ...asRecord(stored?.units), moment: stored?.momentUnits }, unitSystems.si);

    // Light or dark. Someone new follows the system; anyone who has been here before keeps the light
    // look they have always had, until they choose (see useThemeName)
    const theme = ref<ThemePreference>(stored === undefined ? 'system' : 'light');
    /** A stored theme that is none of them, written by hand or a later version: the light one */
    const sanitizeTheme = () => {
      if (!isThemePreference(theme.value)) theme.value = 'light';
    };

    // A moment unit is a pair, so it is stored as one: `units.Moment` is only its label.
    const momentUnits = ref<{ force: ForceUnit; length: LengthUnit }>({ ...initial.moment });

    const units = reactive({
      Length: initial.Length,
      SectionLength: initial.SectionLength,
      Displacement: initial.Displacement,
      Area: initial.Area,
      AreaM2: initial.AreaM2,
      Mass: initial.Mass,
      Force: initial.Force,
      Moment: computed(() => momentLabel(momentUnits.value.force, momentUnits.value.length)),
      Pressure: initial.Pressure,
      ThermalExpansion: initial.ThermalExpansion,
      Angle: 'rad',
      Temperature: initial.Temperature,
      ForceDistance: computed(() => `${units.Force}/${units.Length}`),
      Density: computed(() => `${units.Mass}/${units.Length}3`),
      MassDistance: computed(() => `${units.Mass}/${units.Length}`),
    });

    // TODO: We really don't need to solve anything, but this triggers most of the reactivity we need
    watch(units, () => {
      useProjectStore().solve();
    });

    watch(units, () => {
      if (useAppStore().bottomBarOpen) {
        useAppStore().bottomBarOpen = false;
        nextTick(() => {
          useAppStore().bottomBarOpen = true;
        });
      }
    });

    // The size of one display unit in SI. A value goes to the screen divided by it, and comes back
    // multiplied; compound units are products of their parts.
    const size = computed(() => {
      const length = unitSize.length(units.Length);
      const force = unitSize.force(units.Force);

      return {
        length,
        sectionLength: unitSize.length(units.SectionLength),
        displacement: unitSize.length(units.Displacement),
        area: unitSize.area(units.Area),
        secondMoment: unitSize.secondMoment(units.AreaM2),
        force,
        moment: unitSize.force(momentUnits.value.force) * unitSize.length(momentUnits.value.length),
        forceDistance: force / length,
        pressure: unitSize.pressure(units.Pressure),
        density: unitSize.mass(units.Mass) / length ** 3,
        mass: unitSize.mass(units.Mass),
        massDistance: unitSize.mass(units.Mass) / length,
        temperature: unitSize.temperature(units.Temperature),
        thermalExpansion: unitSize.thermalExpansion(units.ThermalExpansion),
      };
    });

    const convertLength = (value: number) => fromSI(value, size.value.length);
    const convertInverseLength = (value: number) => value * size.value.length;
    const convertSectionLength = (value: number) => fromSI(value, size.value.sectionLength);
    const convertInverseSectionLength = (value: number) => value * size.value.sectionLength;
    const convertDisplacement = (value: number) => fromSI(value, size.value.displacement);
    const convertInverseDisplacement = (value: number) => value * size.value.displacement;
    const convertArea = (value: number) => fromSI(value, size.value.area);
    const convertInverseArea = (value: number) => value * size.value.area;
    const convertAreaM2 = (value: number) => fromSI(value, size.value.secondMoment);
    const convertInverseAreaM2 = (value: number) => value * size.value.secondMoment;
    const convertPressure = (value: number) => fromSI(value, size.value.pressure);
    const convertInversePressure = (value: number) => value * size.value.pressure;
    const convertForce = (value: number) => fromSI(value, size.value.force);
    const convertInverseForce = (value: number) => value * size.value.force;
    const convertMoment = (value: number) => fromSI(value, size.value.moment);
    const convertInverseMoment = (value: number) => value * size.value.moment;
    const convertForceDistance = (value: number) => fromSI(value, size.value.forceDistance);
    const convertInverseForceDistance = (value: number) => value * size.value.forceDistance;
    const convertDensity = (value: number) => fromSI(value, size.value.density);
    const convertInverseDensity = (value: number) => value * size.value.density;
    const convertMass = (value: number) => fromSI(value, size.value.mass);
    const convertInverseMass = (value: number) => value * size.value.mass;
    const convertMassDistance = (value: number) => fromSI(value, size.value.massDistance);
    const convertInverseMassDistance = (value: number) => value * size.value.massDistance;
    const convertTemperature = (value: number) => fromSI(value, size.value.temperature);
    const convertInverseTemperature = (value: number) => value * size.value.temperature;
    const convertThermalExpansion = (value: number) => fromSI(value, size.value.thermalExpansion);
    const convertInverseThermalExpansion = (value: number) => value * size.value.thermalExpansion;

    const unitChoice = (): UnitChoice => ({
      Length: units.Length,
      SectionLength: units.SectionLength,
      Displacement: units.Displacement,
      Area: units.Area,
      AreaM2: units.AreaM2,
      Mass: units.Mass,
      Force: units.Force,
      Pressure: units.Pressure,
      Temperature: units.Temperature,
      ThermalExpansion: units.ThermalExpansion,
      moment: momentUnits.value,
    });

    const applyUnitChoice = ({ moment, ...rest }: UnitChoice) => {
      Object.assign(units, rest);
      momentUnits.value = { ...moment };
    };

    /**
     * The length unit as a person picks it. The grid snap step is kept in metres, and one still at
     * the default of the old unit family moves to the default of the new.
     */
    const setLengthUnit = (unit: LengthUnit) => {
      const viewerStore = useViewerStore();
      viewerStore.gridStep = gridStepAfterUnitChange(viewerStore.gridStep, units.Length, unit);
      units.Length = unit;
    };

    /** SI or US customary when every unit is that system's, null for a custom mix. */
    const unitSystem = computed<UnitSystem | null>({
      get: () => matchUnitSystem(unitChoice()),
      set: (system) => {
        if (!system) return;

        setLengthUnit(unitSystems[system].Length);
        applyUnitChoice(unitSystems[system]);
      },
    });

    /** Called after local storage is read back, which knows nothing of which units exist. */
    const sanitizeUnits = () => applyUnitChoice(sanitizeUnitChoice(unitChoice(), unitSystems.si));

    // Vertical components and angles pass through `vertical` and `angle` on their way to and
    // from the screen, after unit conversion; `axes` holds the letters to label them with.
    const axes = computed(() => axisLetters(axisConvention.value));

    watch(axisConvention, () => {
      if (useAppStore().bottomBarOpen) {
        useAppStore().bottomBarOpen = false;
        nextTick(() => {
          useAppStore().bottomBarOpen = true;
        });
      }
    });

    const onboardingFinished = ref(false);
    /** The "draw your first beam" task is running; see utils/firstBeam.ts. */
    const firstBeamActive = ref(false);
    const lastSeenChangelogVersion = ref('');

    watch(locale, (newLocale) => {
      setLocale(newLocale);
      numberFormatter.value = createDisplayNumberFormat(newLocale, LABEL_DIGITS);
      loadFormatter.value = createDisplayNumberFormat(newLocale, LOAD_DIGITS);
      resultFormatter.value = createDisplayNumberFormat(newLocale, RESULT_DIGITS);
    });

    const zooming = ref(false);

    const tab = ref(null);
    /** The bottom bar's open tab; the nodes' until another is chosen (the tabs only show, see BottomBar) */
    const bottomBarTab = ref('tab-nodes');

    const mouseMode = ref<MouseMode>(MouseMode.NONE);
    const mouse = ref({ x: 0, y: 0, sx: 0, sy: 0 });

    const tabs: Ref<
      {
        title: string;
        component: Raw<Component>;
        props: { id?: string };
        closable: boolean;
        /**
         * What `tab` holds while it is open, kept for good: `tab` is saved, and a tab placed between
         * two others must not take over the saved value of the one after it.
         */
        value: number;
      }[]
    > = ref([
      { title: 'tabView.viewer', component: markRaw(SVGViewer), props: { id: 'viewer' }, closable: false, value: 0 },
      // Next to the drawing it reports on
      { title: 'tabView.report', component: markRaw(Report), props: { id: 'report' }, closable: false, value: 2 },
      //{ title: "tabView.results", component: markRaw(Results), props: {}, closable: true },
      /*
       * Not closable: closing it was a one way door, since nothing ever put it back - the gear opens
       * the same panel in a dialog instead, and the code that would have reopened the tab has been
       * commented out below since it was written.
       */
      {
        title: 'tabView.settings',
        component: markRaw(Settings),
        props: { id: 'settings' },
        closable: false,
        value: 1,
      },
    ]);

    // Until the tab strip has chosen one (it picks the first as it mounts), the first: the drawing
    const openedTab = computed(() =>
      tab.value === null ? (tabs.value[0] ?? null) : (tabs.value.find((t) => t.value === tab.value) ?? null)
    );

    const openSettings = (tab: SettingsTab = 'lang') => {
      openModal(SettingsModal, { tab });
      /*const si = tabs.value.findIndex((t) => t.title === "tabView.settings");

      // If settings already open, switch to it
      if (si !== -1) {
        tab.value = si;
        return;
      }

      tabs.value.push({ title: "tabView.settings", component: markRaw(Settings), props: {}, closable: true });
      tab.value = tabs.value.length - 1;*/
    };

    const panButton = ref(-1);

    /**
     * Share links in the compressed format, about half as long. On by default for new users, as every
     * version since 7 October 2026 reads them; returning users keep what they have saved.
     */
    const shortShareLinks = ref(true);

    /**
     * Share links open with the layers the sharer has on - the diagrams, loads and labels (`?show=`).
     * Off by default, so a link opens with the recipient's own layers, as links always have.
     */
    const shareLayers = ref(false);

    // Everything the settings dialog edits except the language, which is a person's choice rather
    // than a preference to fall back from.
    const resetSettings = () => {
      numberStyle.value = 'scientific';
      applyUnitChoice(unitSystems[suggestBrowserUnitSystem()]);
      axisConvention.value = 'z-down';
      panButton.value = -1;
      theme.value = 'system';
    };

    return {
      inViewerMode,

      onboardingFinished,
      firstBeamActive,
      drawerOpen,
      rightDrawerOpen,
      bottomBarOpen,
      bottomBarHeight,
      locale,
      languageChosen,
      numberFormatter,
      loadFormatter,
      numberStyle,
      resultFormatter,
      formatResultHTML,
      formatResultText,
      units,
      momentUnits,
      unitSystem,
      setLengthUnit,
      sanitizeUnits,
      theme,
      sanitizeTheme,
      zooming,
      tab,
      openedTab,
      tabs,
      bottomBarTab,
      mouseMode,
      mouse,
      openSettings,
      resetSettings,

      panButton,
      shortShareLinks,
      shareLayers,

      // Convert units
      convertLength,
      convertInverseLength,
      convertSectionLength,
      convertInverseSectionLength,
      convertDisplacement,
      convertInverseDisplacement,
      convertArea,
      convertInverseArea,
      convertAreaM2,
      convertInverseAreaM2,
      convertPressure,
      convertInversePressure,
      convertForce,
      convertInverseForce,
      convertMoment,
      convertInverseMoment,
      convertForceDistance,
      convertInverseForceDistance,
      convertDensity,
      convertInverseDensity,
      convertMass,
      convertInverseMass,
      convertMassDistance,
      convertInverseMassDistance,
      convertTemperature,
      convertInverseTemperature,
      convertThermalExpansion,
      convertInverseThermalExpansion,

      axisConvention,
      axes,
      vertical,
      angle,

      lastSeenChangelogVersion,
    };
  },
  {
    persist: {
      pick: [
        'panButton',
        'onboardingFinished',
        'lastSeenChangelogVersion',
        'locale',
        'languageChosen',
        'numberStyle',
        'tab',
        'bottomBarHeight',
        'units.Length',
        'units.SectionLength',
        'units.Displacement',
        'units.Area',
        'units.AreaM2',
        'units.Mass',
        'units.Force',
        'units.Pressure',
        'units.Temperature',
        'units.ThermalExpansion',
        'units.Angle',
        'momentUnits',
        'axisConvention',
        'shortShareLinks',
        'shareLayers',
        'theme',
      ],
      debug: true,
      afterHydrate: ({ store }) => {
        store.sanitizeUnits();
        store.sanitizeTheme();
      },
    },
  }
);
