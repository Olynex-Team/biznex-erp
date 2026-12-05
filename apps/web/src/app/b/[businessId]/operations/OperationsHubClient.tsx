'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  Flame,
  Hammer,
  Layers,
  PackageCheck,
  Plus,
  Receipt,
  Recycle,
  RefreshCw,
  Ruler,
  Scissors,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  computeBillableSqFt,
  computeRectAreaSqFt,
  DimensionUnit,
  formatBdt,
  formatStockQty,
  poishaToBdt,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Input,
  KpiCard,
  Label,
  PageHeader,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';
import { QuickRawMaterialSlideOver } from '@/components/operations/QuickRawMaterialSlideOver';

interface StockLevelRow {
  variantId: string;
  sku: string;
  variantName: string;
  stockUnit: string;
  purchaseUnit?: string | null;
  purchaseUnitMultiplier: number;
  quantityScale: number;
  quantityOnHand: number;
  quantityAvailable: number;
  displayQuantityOnHand: number;
  displayQuantityAvailable: number;
  avgUnitCostPoisha: string;
  retailPricePoisha: string;
  product: {
    id: string;
    name: string;
    category?: string | null;
    sourcingMode: string;
  };
}

interface ScrapSummary {
  totalAvailableKg: number;
  totalScrapRevenuePoisha: string;
  totalWastageCostPoisha: string;
  piles: Array<{
    materialType: string;
    loggedKg: number;
    soldKg: number;
    availableKg: number;
  }>;
  logs: Array<{
    id: string;
    materialType: string;
    deductedDisplayQty: number;
    scrapWeightKg: number;
    estimatedCostLostPoisha: string;
    note?: string | null;
    createdAt: string;
    sourceVariant?: { sku: string; variantName: string; stockUnit: string } | null;
  }>;
  sales: Array<{
    id: string;
    materialType: string;
    weightKgSold: number;
    saleAmountPoisha: string;
    buyerName?: string | null;
    soldAt: string;
  }>;
}

interface EmployeeOption {
  id: string;
  employeeCode: string;
  fullName: string;
}

type HubTab = 'SPEND' | 'FACTORY' | 'FABRICATION' | 'SCRAP';

export function OperationsHubClient({ businessId }: { businessId: string }) {
  const [activeTab, setActiveTab] = useState<HubTab>('SPEND');
  const [levels, setLevels] = useState<StockLevelRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [scrap, setScrap] = useState<ScrapSummary | null>(null);
  const [recentJobs, setRecentJobs] = useState<
    Array<{
      id: string;
      jobNumber: string;
      title: string;
      materialSource: string;
      areaSqFt?: number | null;
      specsJson?: {
        dimensionsLabel?: string;
        actualAreaSqFt?: number;
        billableAreaSqFt?: number;
      } | null;
      materialChargePoisha: string;
      cuttingChargePoisha: string;
      gasConsumableCostPoisha: string;
      customerName?: string | null;
      status: string;
      createdAt: string;
    }>
  >([]);

  // Tab 1: Guided Spend & Buy (no GL jargon!)
  const [spendKind, setSpendKind] = useState<'MATERIAL' | 'BILL' | 'MACHINE' | 'ADS'>('MATERIAL');
  const [spendSaving, setSpendSaving] = useState(false);

  // Material Purchase form
  const [matVariantId, setMatVariantId] = useState('');
  const [matBuyMode, setMatBuyMode] = useState<'PACKS' | 'UNITS'>('PACKS');
  const [matPacks, setMatPacks] = useState('10');
  const [matUnits, setMatUnits] = useState('100');
  const [matTotalBdt, setMatTotalBdt] = useState('');
  const [matUnitCostBdt, setMatUnitCostBdt] = useState('');
  const [matPayAcct, setMatPayAcct] = useState('1000');
  const [matNote, setMatNote] = useState('');

  // Bill / Expense form
  const [billDate, setBillDate] = useState(new Date().toISOString().slice(0, 10));
  const [billCat, setBillCat] = useState('RENT_UTILITIES');
  const [billTitle, setBillTitle] = useState('');
  const [billAmountBdt, setBillAmountBdt] = useState('');
  const [billPayAcct, setBillPayAcct] = useState('1000');
  const [billVendor, setBillVendor] = useState('');

  // Permanent Machine Investment form
  const [machName, setMachName] = useState('');
  const [machDate, setMachDate] = useState(new Date().toISOString().slice(0, 10));
  const [machCostBdt, setMachCostBdt] = useState('');
  const [machLifeMonths, setMachLifeMonths] = useState('60');
  const [machPayAcct, setMachPayAcct] = useState('1010');
  const [machNote, setMachNote] = useState('');

  // Ad Spend form
  const [adDate, setAdDate] = useState(new Date().toISOString().slice(0, 10));
  const [adPlatform, setAdPlatform] = useState('META');
  const [adCampaign, setAdCampaign] = useState('');
  const [adBdtAmount, setAdBdtAmount] = useState('');
  const [adPayAcct, setAdPayAcct] = useState('1010');

  // Tab 2: 1-Click Factory Output + Month-End True-Up
  const [outVariantId, setOutVariantId] = useState('');
  const [outGoodQty, setOutGoodQty] = useState('48');
  const [outScrapQty, setOutScrapQty] = useState('0');
  const [outEmpId, setOutEmpId] = useState('');
  const [outNote, setOutNote] = useState('');
  const [outSaving, setOutSaving] = useState(false);

  const [trueUpCounts, setTrueUpCounts] = useState<Record<string, string>>({});
  const [trueUpSaving, setTrueUpSaving] = useState(false);

  // Tab 3: Cutnex Laser / Custom Fabrication Job Counter
  const [jobTitle, setJobTitle] = useState('');
  const [jobMatSource, setJobMatSource] = useState<'OUR_STOCK' | 'CUSTOMER_SUPPLIED'>('OUR_STOCK');
  const [jobSheetId, setJobSheetId] = useState('');
  const [jobSizeMode, setJobSizeMode] = useState<'DIMENSIONS' | 'DIRECT_SQFT'>('DIMENSIONS');
  const [jobLength, setJobLength] = useState('12');
  const [jobWidth, setJobWidth] = useState('12');
  const [jobDimUnit, setJobDimUnit] = useState<DimensionUnit>('inch');
  const [jobPieceQty, setJobPieceQty] = useState('1');
  const [jobMinOneSqFt, setJobMinOneSqFt] = useState(true);
  const [jobStockDeductMode, setJobStockDeductMode] = useState<'ACTUAL' | 'BILLABLE'>('ACTUAL');
  const [jobRatePerSqFt, setJobRatePerSqFt] = useState('');
  const [jobManualMatCharge, setJobManualMatCharge] = useState(false);
  const [jobAreaSqFt, setJobAreaSqFt] = useState('2.5');
  const [jobMatChargeBdt, setJobMatChargeBdt] = useState('0');
  const [jobCuttingChargeBdt, setJobCuttingChargeBdt] = useState('450');
  const [jobGasCostBdt, setJobGasCostBdt] = useState('40');
  const [jobCustName, setJobCustName] = useState('');
  const [jobCustPhone, setJobCustPhone] = useState('');
  const [jobPayMethod, setJobPayMethod] = useState<'CASH' | 'BKASH' | 'NAGAD' | 'BANK' | 'DUE'>('CASH');
  const [jobSaving, setJobSaving] = useState(false);

  const [rawMatDrawerOpen, setRawMatDrawerOpen] = useState(false);
  const [rawMatDefaultPreset, setRawMatDefaultPreset] = useState<string | undefined>(undefined);

  // Tab 4: Wastage & Sellable Scrap
  const [scrapMatType, setScrapMatType] = useState('MS Sheet Offcuts');
  const [scrapWeightKg, setScrapWeightKg] = useState('15');
  const [scrapSourceId, setScrapSourceId] = useState('');
  const [scrapDeductQty, setScrapDeductQty] = useState('0');
  const [scrapLogNote, setScrapLogNote] = useState('');
  const [loggingScrap, setLoggingScrap] = useState(false);

  const [sellMatType, setSellMatType] = useState('MS Sheet Offcuts');
  const [sellWeightKg, setSellWeightKg] = useState('');
  const [sellAmountBdt, setSellAmountBdt] = useState('');
  const [sellBuyer, setSellBuyer] = useState('');
  const [sellPayAcct, setSellPayAcct] = useState('1000');
  const [sellingScrap, setSellingScrap] = useState(false);

  async function loadAll() {
    try {
      const [lv, empRes, scrapRes, mtoRes] = await Promise.all([
        apiRequest<StockLevelRow[]>(`/businesses/${businessId}/inventory/levels`).catch(() => []),
        apiRequest<{ employees: EmployeeOption[] }>(`/businesses/${businessId}/workforce/employees`).catch(
          () => ({ employees: [] }),
        ),
        apiRequest<ScrapSummary>(`/businesses/${businessId}/production/scrap/summary`).catch(() => null),
        apiRequest<typeof recentJobs>(`/businesses/${businessId}/production/mto`).catch(() => []),
      ]);
      setLevels(lv);
      setEmployees(empRes.employees || []);
      setScrap(scrapRes);
      setRecentJobs(Array.isArray(mtoRes) ? mtoRes.slice(0, 12) : []);

      if (lv.length > 0) {
        if (!matVariantId) setMatVariantId(lv[0]!.variantId);
        const sheetCandidate =
          lv.find((l) => l.stockUnit === 'sqft') || lv[0]!;
        if (!jobSheetId) setJobSheetId(sheetCandidate.variantId);
        if (!outVariantId) {
          const mfg =
            lv.find((l) => l.product.sourcingMode === 'MANUFACTURED') || lv[0]!;
          setOutVariantId(mfg.variantId);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load operations hub');
    }
  }

  useEffect(() => {
    void loadAll();
  }, [businessId]);

  const selectedMat = useMemo(
    () => levels.find((l) => l.variantId === matVariantId),
    [levels, matVariantId],
  );

  const selectedJobSheet = useMemo(
    () => levels.find((l) => l.variantId === jobSheetId),
    [levels, jobSheetId],
  );

  const singlePieceSqFt = useMemo(
    () =>
      jobSizeMode === 'DIMENSIONS'
        ? computeRectAreaSqFt(Number(jobLength), Number(jobWidth), jobDimUnit)
        : Number(jobAreaSqFt || 0),
    [jobSizeMode, jobLength, jobWidth, jobDimUnit, jobAreaSqFt],
  );

  const actualAreaSqFt = useMemo(
    () =>
      jobSizeMode === 'DIMENSIONS'
        ? Number((singlePieceSqFt * Math.max(1, Number(jobPieceQty || 1))).toFixed(4))
        : Number(jobAreaSqFt || 0),
    [jobSizeMode, singlePieceSqFt, jobPieceQty, jobAreaSqFt],
  );

  const billableSqFt = useMemo(
    () => computeBillableSqFt(actualAreaSqFt, jobMinOneSqFt ? 1 : 0),
    [actualAreaSqFt, jobMinOneSqFt],
  );

  const stockAreaToDeduct =
    jobStockDeductMode === 'BILLABLE' ? billableSqFt : actualAreaSqFt;

  useEffect(() => {
    if (!selectedJobSheet) return;
    const savedRate = poishaToBdt(selectedJobSheet.retailPricePoisha);
    setJobRatePerSqFt(savedRate > 0 ? String(savedRate) : '');
    setJobManualMatCharge(false);
  }, [selectedJobSheet?.variantId, selectedJobSheet?.retailPricePoisha]);

  useEffect(() => {
    if (jobManualMatCharge) return;
    const rate = Number(jobRatePerSqFt || 0);
    if (rate > 0) {
      setJobMatChargeBdt(String(Math.round(billableSqFt * rate)));
    }
  }, [billableSqFt, jobRatePerSqFt, jobManualMatCharge]);

  const rawMaterialLevels = useMemo(
    () =>
      levels.filter(
        (l) =>
          l.stockUnit !== 'pcs' ||
          l.product.sourcingMode === 'PURCHASED' ||
          l.purchaseUnitMultiplier > 1,
      ),
    [levels],
  );

  async function submitSpendAction(e: React.FormEvent) {
    e.preventDefault();
    setSpendSaving(true);
    try {
      if (spendKind === 'MATERIAL') {
        if (!selectedMat) {
          toast.error('Please pick a material/item from your catalog first');
          return;
        }
        const usePacks =
          matBuyMode === 'PACKS' && selectedMat.purchaseUnitMultiplier > 1;
        const packsNum = Number(matPacks || 0);
        const unitsNum = usePacks
          ? packsNum * selectedMat.purchaseUnitMultiplier
          : Number(matUnits || 0);
        if (unitsNum <= 0) {
          toast.error('Quantity must be greater than zero');
          return;
        }
        const totalCost = Number(matTotalBdt || 0);
        const unitCost =
          totalCost > 0
            ? totalCost / unitsNum
            : Number(matUnitCostBdt || poishaToBdt(selectedMat.avgUnitCostPoisha));

        await apiRequest(`/businesses/${businessId}/inventory/receive`, {
          method: 'POST',
          body: {
            variantId: selectedMat.variantId,
            ...(usePacks ? { purchasePacks: packsNum } : {}),
            quantity: unitsNum,
            unitCostBdt: unitCost,
            ...(totalCost > 0 ? { totalPurchaseCostBdt: totalCost } : {}),
            creditAccountCode: matPayAcct,
            note: matNote || undefined,
          },
        });
        toast.success(
          `Stock added: ${unitsNum.toFixed(selectedMat.quantityScale > 1 ? 2 : 0)} ${selectedMat.stockUnit} of ${selectedMat.product.name}`,
        );
        setMatTotalBdt('');
        setMatNote('');
      } else if (spendKind === 'BILL') {
        await apiRequest(`/businesses/${businessId}/expenses`, {
          method: 'POST',
          body: {
            expenseDate: billDate,
            category: billCat,
            title: billTitle,
            amountBdt: Number(billAmountBdt),
            paymentAccountCode: billPayAcct,
            vendorName: billVendor || undefined,
          },
        });
        toast.success(`Recorded expense: ${billTitle}`);
        setBillTitle('');
        setBillAmountBdt('');
        setBillVendor('');
      } else if (spendKind === 'MACHINE') {
        await apiRequest(`/businesses/${businessId}/assets`, {
          method: 'POST',
          body: {
            name: machName,
            category: 'MACHINERY',
            purchaseDate: machDate,
            purchaseCostBdt: Number(machCostBdt),
            usefulLifeMonths: Number(machLifeMonths || 60),
            paymentAccountCode: machPayAcct,
            note: machNote || undefined,
          },
        });
        toast.success(
          `Registered "${machName}" under Permanent Investment (excluded from daily product costs)`,
        );
        setMachName('');
        setMachCostBdt('');
        setMachNote('');
      } else {
        await apiRequest(`/businesses/${businessId}/marketing/ad-spend`, {
          method: 'POST',
          body: {
            spendDate: adDate,
            platform: adPlatform,
            campaignName: adCampaign || undefined,
            bdtAmount: Number(adBdtAmount),
            paymentAccountCode: adPayAcct,
          },
        });
        toast.success(`Ad spend recorded (${adPlatform})`);
        setAdCampaign('');
        setAdBdtAmount('');
      }
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save entry');
    } finally {
      setSpendSaving(false);
    }
  }

  async function submitQuickOutput(e: React.FormEvent) {
    e.preventDefault();
    if (!outVariantId) {
      toast.error('Select a finished product variant');
      return;
    }
    setOutSaving(true);
    try {
      const res = await apiRequest<{ orderNumber: string; actualUnitCostPoisha: string }>(
        `/businesses/${businessId}/production/quick-output`,
        {
          method: 'POST',
          body: {
            outputVariantId: outVariantId,
            goodQuantity: Number(outGoodQty),
            scrapQuantity: Number(outScrapQty || 0),
            assignedEmployeeId: outEmpId || undefined,
            note: outNote || undefined,
          },
        },
      );
      toast.success(
        `Logged ${outGoodQty} units (${res.orderNumber}) · Actual unit cost ${formatBdt(res.actualUnitCostPoisha)}`,
      );
      setOutNote('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to log daily output');
    } finally {
      setOutSaving(false);
    }
  }

  async function submitTrueUp(e: React.FormEvent) {
    e.preventDefault();
    const items = Object.entries(trueUpCounts)
      .filter(([, val]) => val !== '' && !Number.isNaN(Number(val)))
      .map(([variantId, val]) => ({
        variantId,
        physicalDisplayQty: Number(val),
      }));

    if (items.length === 0) {
      toast.error('Enter at least one physical count to reconcile');
      return;
    }

    setTrueUpSaving(true);
    try {
      const res = await apiRequest<{ adjustments: Array<unknown> }>(
        `/businesses/${businessId}/production/material-true-up`,
        {
          method: 'POST',
          body: { items },
        },
      );
      toast.success(`Reconciled ${res.adjustments.length} material stock line(s)`);
      setTrueUpCounts({});
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'True-up failed');
    } finally {
      setTrueUpSaving(false);
    }
  }

  async function submitFabricationJob(e: React.FormEvent) {
    e.preventDefault();
    setJobSaving(true);
    try {
      const dimensionsLabel =
        jobMatSource === 'OUR_STOCK'
          ? jobSizeMode === 'DIMENSIONS'
            ? `${jobLength}×${jobWidth} ${jobDimUnit} (×${jobPieceQty || 1}) · ${actualAreaSqFt.toFixed(2)} sqft actual / ${billableSqFt.toFixed(2)} sqft billed`
            : `${actualAreaSqFt.toFixed(2)} sqft actual / ${billableSqFt.toFixed(2)} sqft billed`
          : undefined;

      const created = await apiRequest<{ jobNumber: string }>(
        `/businesses/${businessId}/production/fabrication-job`,
        {
          method: 'POST',
          body: {
            title: jobTitle,
            materialSource: jobMatSource,
            ...(jobMatSource === 'OUR_STOCK'
              ? {
                  sheetVariantId: jobSheetId || undefined,
                  areaSqFt: stockAreaToDeduct,
                  billableAreaSqFt: billableSqFt,
                  dimensionsLabel,
                  materialChargeBdt: Number(jobMatChargeBdt || 0),
                }
              : {}),
            cuttingChargeBdt: Number(jobCuttingChargeBdt || 0),
            gasConsumableCostBdt: Number(jobGasCostBdt || 0),
            customerName: jobCustName || undefined,
            customerPhone: jobCustPhone || undefined,
            paymentMethod: jobPayMethod,
          },
        },
      );
      toast.success(`Job ${created.jobNumber} recorded & synced to ledger!`);
      setJobTitle('');
      setJobCustName('');
      setJobCustPhone('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create job');
    } finally {
      setJobSaving(false);
    }
  }

  async function submitLogScrap(e: React.FormEvent) {
    e.preventDefault();
    setLoggingScrap(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/scrap/log`, {
        method: 'POST',
        body: {
          materialType: scrapMatType,
          scrapWeightKg: Number(scrapWeightKg),
          ...(scrapSourceId && Number(scrapDeductQty || 0) > 0
            ? {
                sourceVariantId: scrapSourceId,
                deductedDisplayQty: Number(scrapDeductQty),
              }
            : {}),
          note: scrapLogNote || undefined,
        },
      });
      toast.success(`Added ${scrapWeightKg} kg to sellable scrap inventory`);
      setScrapDeductQty('0');
      setScrapLogNote('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to log scrap');
    } finally {
      setLoggingScrap(false);
    }
  }

  async function submitSellScrap(e: React.FormEvent) {
    e.preventDefault();
    setSellingScrap(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/scrap/sell`, {
        method: 'POST',
        body: {
          materialType: sellMatType,
          weightKgSold: Number(sellWeightKg),
          saleAmountBdt: Number(sellAmountBdt),
          buyerName: sellBuyer || undefined,
          paymentAccountCode: sellPayAcct,
        },
      });
      toast.success(`Scrap sale of ৳${sellAmountBdt} recorded in revenue!`);
      setSellWeightKg('');
      setSellAmountBdt('');
      setSellBuyer('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to sell scrap');
    } finally {
      setSellingScrap(false);
    }
  }

  const jobTotalCharge =
    (jobMatSource === 'OUR_STOCK' ? Number(jobMatChargeBdt || 0) : 0) +
    Number(jobCuttingChargeBdt || 0);
  const estSheetCost =
    jobMatSource === 'OUR_STOCK' && selectedJobSheet
      ? poishaToBdt(selectedJobSheet.avgUnitCostPoisha) * stockAreaToDeduct
      : 0;
  const estJobGrossMargin =
    jobTotalCharge - estSheetCost - Number(jobGasCostBdt || 0);

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Daily Operations Hub (দৈনিক সহজ হিসাব)"
          subtitle="Plain-language daily actions for shop-floor managers — materials stay in stock until sold, and machines stay in CAPEX payback."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setRawMatDefaultPreset(
                    activeTab === 'FABRICATION' ? 'SHEET_4X8' : undefined,
                  );
                  setRawMatDrawerOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                <span>Add Raw Material / Sheet</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadAll()}
              >
                <RefreshCw className="h-4 w-4" />
                <span>Refresh</span>
              </Button>
              <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as HubTab)}>
                <TabsList>
                  <TabsTrigger value="SPEND">
                    <Receipt className="h-4 w-4" />
                    <span>Spend &amp; Buy</span>
                  </TabsTrigger>
                  <TabsTrigger value="FACTORY">
                    <Factory className="h-4 w-4" />
                    <span>Daily Output</span>
                  </TabsTrigger>
                  <TabsTrigger value="FABRICATION">
                    <Scissors className="h-4 w-4" />
                    <span>Laser / Cut Job</span>
                  </TabsTrigger>
                  <TabsTrigger value="SCRAP">
                    <Recycle className="h-4 w-4" />
                    <span>Wastage &amp; Scrap</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          }
        />

        {/* Quick Context KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Tracked Stock Items"
            value={String(levels.length)}
            hint="Finished goods & raw materials"
            icon={Boxes}
          />
          <KpiCard
            label="Recent Custom / Laser Jobs"
            value={String(recentJobs.length)}
            hint="Our-sheet & toll-cutting orders"
            icon={Scissors}
            tone="teal"
          />
          <KpiCard
            label="Sellable Scrap Pile"
            value={`${scrap?.totalAvailableKg ?? 0} kg`}
            hint="Ready to sell to scrap buyers"
            icon={Recycle}
            tone="amber"
          />
          <KpiCard
            label="Scrap Revenue Recovered"
            value={formatBdt(scrap?.totalScrapRevenuePoisha ?? '0')}
            hint="Posted directly to Scrap Income"
            icon={Sparkles}
            tone="teal"
          />
        </div>

        {/* TAB 1: SPEND & BUY WIZARD */}
        {activeTab === 'SPEND' && (
          <section className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-5">
            <div>
              <h2 className="text-base font-bold text-foreground">
                What did you buy or pay for today?
              </h2>
              <p className="text-sm text-muted-foreground">
                Pick the simple category below — Biznex automatically chooses the correct accounting ledger so profit never gets distorted.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  key: 'MATERIAL' as const,
                  title: 'Raw Material / Sheets',
                  desc: 'MS sheets, SS pipe, rods, rope (held in stock until used)',
                  icon: Layers,
                },
                {
                  key: 'BILL' as const,
                  title: 'Gas, Rent & Daily Bills',
                  desc: 'Gas cylinders, warehouse rent, electricity, repair',
                  icon: Flame,
                },
                {
                  key: 'MACHINE' as const,
                  title: 'Permanent Machine',
                  desc: 'Laser cutter, welding/color machine (CAPEX Payback)',
                  icon: Hammer,
                },
                {
                  key: 'ADS' as const,
                  title: 'Facebook / TikTok Ads',
                  desc: 'Direct ad boost & campaign spend',
                  icon: Sparkles,
                },
              ].map((card) => {
                const Icon = card.icon;
                const active = spendKind === card.key;
                return (
                  <Button
                    key={card.key}
                    type="button"
                    variant={active ? 'brand' : 'outline'}
                    onClick={() => setSpendKind(card.key)}
                    className="h-auto flex-col items-start gap-1.5 p-4 text-left whitespace-normal"
                  >
                    <div className="flex items-center gap-2 font-bold">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{card.title}</span>
                    </div>
                    <span
                      className={`text-sm font-normal ${
                        active ? 'text-white/90' : 'text-muted-foreground'
                      }`}
                    >
                      {card.desc}
                    </span>
                  </Button>
                );
              })}
            </div>

            <form onSubmit={submitSpendAction} className="space-y-4 rounded-xl border border-border bg-muted/30 p-5">
              {spendKind === 'MATERIAL' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label>Material / Product SKU *</Label>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRawMatDefaultPreset(undefined);
                            setRawMatDrawerOpen(true);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>+ Quick Add Material / Sheet</span>
                        </Button>
                      </div>
                      <AppSelect
                        value={matVariantId}
                        onValueChange={setMatVariantId}
                        options={levels.map((l) => ({
                          value: l.variantId,
                          label: `${l.product.name} — ${l.variantName} (${formatStockQty(l.quantityAvailable, l.stockUnit, l.quantityScale, l.purchaseUnit, l.purchaseUnitMultiplier)})`,
                        }))}
                      />
                      {levels.length === 0 && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          No materials yet — click &ldquo;+ Quick Add Material / Sheet&rdquo; above to add a sheet, pipe, rod, or packaging in 4 simple fields.
                        </p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label>Paid From *</Label>
                      <AppSelect
                        value={matPayAcct}
                        onValueChange={setMatPayAcct}
                        options={[
                          { value: '1000', label: 'Cash in Hand' },
                          { value: '1010', label: 'Bank Transfer / Card' },
                          { value: '1020', label: 'bKash / Nagad' },
                          { value: '2000', label: 'Supplier Due (On Credit)' },
                        ]}
                      />
                    </div>
                  </div>

                  {selectedMat && selectedMat.purchaseUnitMultiplier > 1 && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-sm dark:border-teal-900 dark:bg-teal-950/30">
                      <Badge variant="info">
                        1 {selectedMat.purchaseUnit || 'pack'} = {selectedMat.purchaseUnitMultiplier} {selectedMat.stockUnit}
                      </Badge>
                      <Button
                        type="button"
                        size="sm"
                        variant={matBuyMode === 'PACKS' ? 'brand' : 'outline'}
                        onClick={() => setMatBuyMode('PACKS')}
                      >
                        Buy by {selectedMat.purchaseUnit || 'Packs'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={matBuyMode === 'UNITS' ? 'brand' : 'outline'}
                        onClick={() => setMatBuyMode('UNITS')}
                      >
                        Buy by {selectedMat.stockUnit}
                      </Button>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-3">
                    {matBuyMode === 'PACKS' && (selectedMat?.purchaseUnitMultiplier ?? 1) > 1 ? (
                      <div className="space-y-1.5">
                        <Label>
                          Number of {selectedMat?.purchaseUnit || 'Packs'} *
                        </Label>
                        <Input
                          required
                          type="number"
                          step="0.01"
                          value={matPacks}
                          onChange={(e) => setMatPacks(e.target.value)}
                        />
                        <p className="text-sm text-muted-foreground">
                          = {(Number(matPacks || 0) * (selectedMat?.purchaseUnitMultiplier || 1)).toFixed(2)} {selectedMat?.stockUnit}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label>Quantity ({selectedMat?.stockUnit || 'pcs'}) *</Label>
                        <Input
                          required
                          type="number"
                          step="0.01"
                          value={matUnits}
                          onChange={(e) => setMatUnits(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label>Total Bill Amount (৳) (auto-calculates rate)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={matTotalBdt}
                        onChange={(e) => setMatTotalBdt(e.target.value)}
                        placeholder="e.g. 60000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Or Unit Cost per {selectedMat?.stockUnit || 'pc'} (৳)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={matUnitCostBdt}
                        onChange={(e) => setMatUnitCostBdt(e.target.value)}
                        placeholder={selectedMat ? String(poishaToBdt(selectedMat.avgUnitCostPoisha)) : '0'}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Supplier / Bill Note (optional)</Label>
                    <Input
                      value={matNote}
                      onChange={(e) => setMatNote(e.target.value)}
                      placeholder="e.g. Bought 60k metal sheet from Nawabpur steel market"
                    />
                  </div>
                </>
              )}

              {spendKind === 'BILL' && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Bill Category *</Label>
                    <AppSelect
                      value={billCat}
                      onValueChange={setBillCat}
                      options={[
                        { value: 'RENT_UTILITIES', label: 'Warehouse Rent & Electricity' },
                        { value: 'PRODUCTION', label: 'Daily Gas Cylinder / Cutting Consumable' },
                        { value: 'MAINTENANCE', label: 'Machine Repair & Maintenance' },
                        { value: 'LOGISTICS', label: 'Local Transport / Rickshaw / Van' },
                        { value: 'OTHER', label: 'Other Workshop Bill' },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Description *</Label>
                    <Input
                      required
                      value={billTitle}
                      onChange={(e) => setBillTitle(e.target.value)}
                      placeholder="e.g. 2 Oxygen Gas Cylinders / November Rent"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Amount (৳) *</Label>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      value={billAmountBdt}
                      onChange={(e) => setBillAmountBdt(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Date *</Label>
                    <Input
                      required
                      type="date"
                      value={billDate}
                      onChange={(e) => setBillDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Paid From</Label>
                    <AppSelect
                      value={billPayAcct}
                      onValueChange={setBillPayAcct}
                      options={[
                        { value: '1000', label: 'Cash in Hand' },
                        { value: '1010', label: 'Bank Account' },
                        { value: '1020', label: 'bKash / Nagad' },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Vendor / Payee</Label>
                    <Input
                      value={billVendor}
                      onChange={(e) => setBillVendor(e.target.value)}
                      placeholder="Optional"
                    />
                  </div>
                </div>
              )}

              {spendKind === 'MACHINE' && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Machine / Equipment Name *</Label>
                    <Input
                      required
                      value={machName}
                      onChange={(e) => setMachName(e.target.value)}
                      placeholder="e.g. Fiber Laser Cutter 1500W / Cutting & Jhalai Machine"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Total Purchase Cost (৳) *</Label>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      value={machCostBdt}
                      onChange={(e) => setMachCostBdt(e.target.value)}
                      placeholder="e.g. 3300000"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Purchase Date *</Label>
                    <Input
                      required
                      type="date"
                      value={machDate}
                      onChange={(e) => setMachDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Useful Life (Months, for Tax/CA)</Label>
                    <Input
                      type="number"
                      min="1"
                      value={machLifeMonths}
                      onChange={(e) => setMachLifeMonths(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Funding Source</Label>
                    <AppSelect
                      value={machPayAcct}
                      onValueChange={setMachPayAcct}
                      options={[
                        { value: '3000', label: 'Owner Investment / Capital' },
                        { value: '1010', label: 'Bank Account' },
                        { value: '1000', label: 'Cash in Hand' },
                        { value: '2400', label: 'Business Loan' },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-3">
                    <Label>Note</Label>
                    <Input
                      value={machNote}
                      onChange={(e) => setMachNote(e.target.value)}
                      placeholder="Tracked in CAPEX Payback Tracker — will NOT pollute daily product cost"
                    />
                  </div>
                </div>
              )}

              {spendKind === 'ADS' && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label>Platform</Label>
                    <AppSelect
                      value={adPlatform}
                      onValueChange={setAdPlatform}
                      options={[
                        { value: 'META', label: 'Facebook / Meta' },
                        { value: 'TIKTOK', label: 'TikTok' },
                        { value: 'GOOGLE', label: 'Google Ads' },
                        { value: 'BOOST', label: 'Direct Page Boost' },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Amount (৳) *</Label>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      value={adBdtAmount}
                      onChange={(e) => setAdBdtAmount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Campaign Note</Label>
                    <Input
                      value={adCampaign}
                      onChange={(e) => setAdCampaign(e.target.value)}
                      placeholder="e.g. Smart Nirani Video"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Date &amp; Source</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        type="date"
                        value={adDate}
                        onChange={(e) => setAdDate(e.target.value)}
                      />
                      <AppSelect
                        value={adPayAcct}
                        onValueChange={setAdPayAcct}
                        options={[
                          { value: '1010', label: 'Bank' },
                          { value: '1020', label: 'MFS' },
                          { value: '1000', label: 'Cash' },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <Button type="submit" variant="brand" disabled={spendSaving}>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{spendSaving ? 'Saving...' : 'Save Entry'}</span>
                </Button>
              </div>
            </form>
          </section>
        )}

        {/* TAB 2: KHAMARI AGRO 1-CLICK DAILY OUTPUT & MONTH-END TRUE-UP */}
        {activeTab === 'FACTORY' && (
          <div className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={submitQuickOutput}
              className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4"
            >
              <div className="flex items-center gap-2">
                <Factory className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    1-Click Daily Production Output
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Enter today&apos;s finished units — raw sheet/pipe/rod &amp; packaging from the active BOM auto-deduct in the background.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                <strong>2 Ways to Run:</strong> BOM Recipe ON = auto-deducts sheet/pipe/rod per unit.{' '}
                <strong>Zero-BOM Simple Mode:</strong> skip BOM recipes, leave finished product Cost at ৳0, log output daily, and count leftover raw materials once a month on the right (zero double-counting).
              </div>

              <div className="space-y-1.5">
                <Label>Finished Product Built Today *</Label>
                <AppSelect
                  value={outVariantId}
                  onValueChange={setOutVariantId}
                  options={levels.map((l) => ({
                    value: l.variantId,
                    label: `${l.product.name} (${l.sku}) · On hand: ${l.displayQuantityOnHand} ${l.stockUnit}`,
                  }))}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Good Units Produced Today *</Label>
                  <Input
                    required
                    type="number"
                    min="1"
                    value={outGoodQty}
                    onChange={(e) => setOutGoodQty(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Damaged / Rejected Units</Label>
                  <Input
                    type="number"
                    min="0"
                    value={outScrapQty}
                    onChange={(e) => setOutScrapQty(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Factory Karigar / Supervisor (Optional)</Label>
                  <AppSelect
                    value={outEmpId || 'NONE'}
                    onValueChange={(v) => setOutEmpId(v === 'NONE' ? '' : v)}
                    options={[
                      { value: 'NONE', label: 'No specific employee (Team batch)' },
                      ...employees.map((emp) => ({
                        value: emp.id,
                        label: `${emp.fullName} (${emp.employeeCode})`,
                      })),
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Batch Note</Label>
                  <Input
                    value={outNote}
                    onChange={(e) => setOutNote(e.target.value)}
                    placeholder="e.g. Evening factory shift"
                  />
                </div>
              </div>

              <Button type="submit" variant="brand" disabled={outSaving}>
                <PackageCheck className="h-4 w-4" />
                <span>{outSaving ? 'Posting Output...' : 'Log Today’s Production'}</span>
              </Button>
            </form>

            <form
              onSubmit={submitTrueUp}
              className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4"
            >
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Month-End Physical Material True-Up
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Count your remaining metal sheets, SS pipes, rods &amp; packaging once a month. Any difference vs. BOM estimates auto-adjusts COGS variance.
                  </p>
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/50 text-sm text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Material / Item</th>
                      <th className="px-3 py-2 font-semibold">ERP Book</th>
                      <th className="px-3 py-2 font-semibold">Actual Physical Count</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rawMaterialLevels.map((l) => (
                      <tr key={l.variantId}>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-foreground">{l.product.name}</p>
                          <p className="font-mono text-sm text-muted-foreground">{l.sku}</p>
                        </td>
                        <td className="px-3 py-2 font-mono text-foreground">
                          {l.displayQuantityOnHand} {l.stockUnit}
                        </td>
                        <td className="px-3 py-2 w-40">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={trueUpCounts[l.variantId] ?? ''}
                            onChange={(e) =>
                              setTrueUpCounts((prev) => ({
                                ...prev,
                                [l.variantId]: e.target.value,
                              }))
                            }
                            placeholder={`Count (${l.stockUnit})`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Button type="submit" variant="outline" disabled={trueUpSaving}>
                <CheckCircle2 className="h-4 w-4" />
                <span>{trueUpSaving ? 'Reconciling...' : 'Reconcile Physical Stock'}</span>
              </Button>
            </form>
          </div>
        )}

        {/* TAB 3: CUTNEX LASER / CUSTOM FABRICATION COUNTER */}
        {activeTab === 'FABRICATION' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={submitFabricationJob}
              className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4 lg:col-span-7"
            >
              <div className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Laser Cutting &amp; Fabrication Order Counter
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Charge by sq.ft. from your 4×8 metal sheets OR log cutting-only service when the customer brings their own sheet.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Button
                  type="button"
                  variant={jobMatSource === 'OUR_STOCK' ? 'brand' : 'outline'}
                  onClick={() => setJobMatSource('OUR_STOCK')}
                >
                  Our Sheet + Cutting (Deduct Sq.Ft.)
                </Button>
                <Button
                  type="button"
                  variant={jobMatSource === 'CUSTOMER_SUPPLIED' ? 'brand' : 'outline'}
                  onClick={() => setJobMatSource('CUSTOMER_SUPPLIED')}
                >
                  Customer&apos;s Own Sheet (Cutting Only)
                </Button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Job / Design Title *</Label>
                  <Input
                    required
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="e.g. Custom Islamic Calligraphy Panel (1.2mm MS)"
                  />
                </div>

                {jobMatSource === 'OUR_STOCK' && (
                  <>
                    <div className="space-y-1.5 sm:col-span-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label>Metal Sheet Grade (Stock deducted by Sq.Ft.)</Label>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRawMatDefaultPreset('SHEET_4X8');
                            setRawMatDrawerOpen(true);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>+ Quick Add 4×8 Sheet</span>
                        </Button>
                      </div>
                      <AppSelect
                        value={jobSheetId}
                        onValueChange={setJobSheetId}
                        options={levels.map((l) => ({
                          value: l.variantId,
                          label: `${l.product.name} · ${l.variantName} (${formatStockQty(l.quantityAvailable, l.stockUnit, l.quantityScale, l.purchaseUnit, l.purchaseUnitMultiplier)})`,
                        }))}
                      />
                    </div>

                    <div className="sm:col-span-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 space-y-3 dark:border-teal-900 dark:bg-teal-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
                          <Ruler className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                          <span>Sheet Size &amp; 1 Sq.Ft. Minimum Billing</span>
                        </div>
                        <div className="flex gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant={jobSizeMode === 'DIMENSIONS' ? 'brand' : 'outline'}
                            onClick={() => setJobSizeMode('DIMENSIONS')}
                          >
                            Length × Width
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={jobSizeMode === 'DIRECT_SQFT' ? 'brand' : 'outline'}
                            onClick={() => setJobSizeMode('DIRECT_SQFT')}
                          >
                            Direct Sq.Ft.
                          </Button>
                        </div>
                      </div>

                      {jobSizeMode === 'DIMENSIONS' ? (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          <div className="space-y-1">
                            <Label className="text-xs">Length</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={jobLength}
                              onChange={(e) => {
                                setJobLength(e.target.value);
                                setJobManualMatCharge(false);
                              }}
                              className="font-mono"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Width</Label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={jobWidth}
                              onChange={(e) => {
                                setJobWidth(e.target.value);
                                setJobManualMatCharge(false);
                              }}
                              className="font-mono"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Unit</Label>
                            <AppSelect
                              value={jobDimUnit}
                              onValueChange={(v) => {
                                setJobDimUnit(v as DimensionUnit);
                                setJobManualMatCharge(false);
                              }}
                              options={[
                                { value: 'inch', label: 'Inches' },
                                { value: 'ft', label: 'Feet' },
                              ]}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Qty (Pieces)</Label>
                            <Input
                              type="number"
                              min="1"
                              value={jobPieceQty}
                              onChange={(e) => {
                                setJobPieceQty(e.target.value);
                                setJobManualMatCharge(false);
                              }}
                              className="font-mono"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <Label className="text-xs">Actual Sheet Area Used (Sq.Ft.) *</Label>
                          <Input
                            required
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={jobAreaSqFt}
                            onChange={(e) => {
                              setJobAreaSqFt(e.target.value);
                              setJobManualMatCharge(false);
                            }}
                            className="font-mono"
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={jobMinOneSqFt}
                            onCheckedChange={(v) => {
                              setJobMinOneSqFt(Boolean(v));
                              setJobManualMatCharge(false);
                            }}
                            aria-label="Enforce 1 sq.ft. minimum customer billing"
                          />
                          <span className="text-xs font-semibold text-foreground">
                            1.00 sq.ft. Minimum Charge
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs text-muted-foreground">Deduct Stock:</span>
                          <Button
                            type="button"
                            size="sm"
                            variant={jobStockDeductMode === 'ACTUAL' ? 'brand' : 'outline'}
                            onClick={() => setJobStockDeductMode('ACTUAL')}
                          >
                            Actual ({actualAreaSqFt.toFixed(2)})
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={jobStockDeductMode === 'BILLABLE' ? 'brand' : 'outline'}
                            onClick={() => setJobStockDeductMode('BILLABLE')}
                          >
                            Billed ({billableSqFt.toFixed(2)})
                          </Button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="secondary">
                          Actual Cut: {actualAreaSqFt.toFixed(2)} sqft
                        </Badge>
                        <Badge variant="info">
                          Billable Area: {billableSqFt.toFixed(2)} sqft
                        </Badge>
                        <Badge variant="warning">
                          Stock Deducted: {stockAreaToDeduct.toFixed(2)} sqft
                        </Badge>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Sheet Rate per Sq.Ft. (৳)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={jobRatePerSqFt}
                        onChange={(e) => {
                          setJobRatePerSqFt(e.target.value);
                          setJobManualMatCharge(false);
                        }}
                        placeholder="e.g. 220"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Sheet Charge to Customer (৳)</Label>
                      <Input
                        required
                        type="number"
                        step="0.01"
                        min="0"
                        value={jobMatChargeBdt}
                        onChange={(e) => {
                          setJobManualMatCharge(true);
                          setJobMatChargeBdt(e.target.value);
                        }}
                        className="font-mono"
                      />
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <Label>Laser Cutting Service Charge (৳) *</Label>
                  <Input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={jobCuttingChargeBdt}
                    onChange={(e) => setJobCuttingChargeBdt(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Est. Gas / Nozzle Cost (৳)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={jobGasCostBdt}
                    onChange={(e) => setJobGasCostBdt(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Customer Name</Label>
                  <Input
                    value={jobCustName}
                    onChange={(e) => setJobCustName(e.target.value)}
                    placeholder="Walk-in / Workshop client"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Phone &amp; Payment</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={jobCustPhone}
                      onChange={(e) => setJobCustPhone(e.target.value)}
                      placeholder="017..."
                    />
                    <AppSelect
                      value={jobPayMethod}
                      onValueChange={(v) => setJobPayMethod(v as typeof jobPayMethod)}
                      options={[
                        { value: 'CASH', label: 'Cash Paid' },
                        { value: 'BKASH', label: 'bKash' },
                        { value: 'NAGAD', label: 'Nagad' },
                        { value: 'BANK', label: 'Bank' },
                        { value: 'DUE', label: 'Due / Unpaid' },
                      ]}
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 rounded-lg border border-border bg-muted/40 p-4 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-muted-foreground">Total Customer Bill</p>
                  <p className="text-lg font-extrabold text-foreground">
                    ৳{jobTotalCharge.toFixed(0)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Est. Sheet + Gas Cost</p>
                  <p className="text-lg font-bold text-foreground">
                    ৳{(estSheetCost + Number(jobGasCostBdt || 0)).toFixed(0)}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Est. Job Gross Margin</p>
                  <p
                    className={`text-lg font-extrabold ${
                      estJobGrossMargin >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'
                    }`}
                  >
                    ৳{estJobGrossMargin.toFixed(0)}
                  </p>
                </div>
              </div>

              <Button type="submit" variant="brand" disabled={jobSaving}>
                <CheckCircle2 className="h-4 w-4" />
                <span>{jobSaving ? 'Recording Job...' : 'Complete & Record Job'}</span>
              </Button>
            </form>

            <section className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4 lg:col-span-5">
              <h2 className="text-base font-bold text-foreground">Recent Workshop Jobs</h2>
              <div className="space-y-2.5">
                {recentJobs.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                    No fabrication jobs recorded yet.
                  </p>
                ) : (
                  recentJobs.map((j) => {
                    const totalBill =
                      BigInt(j.materialChargePoisha || '0') +
                      BigInt(j.cuttingChargePoisha || '0');
                    return (
                      <div
                        key={j.id}
                        className="rounded-lg border border-border bg-muted/30 p-3.5 text-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-foreground">{j.jobNumber}</span>
                          <Badge
                            variant={
                              j.materialSource === 'CUSTOMER_SUPPLIED' ? 'info' : 'secondary'
                            }
                          >
                            {j.materialSource === 'CUSTOMER_SUPPLIED'
                              ? 'Customer Sheet'
                              : `${j.areaSqFt ?? 0} sqft Our Sheet`}
                          </Badge>
                        </div>
                        <p className="mt-1 font-semibold text-foreground">{j.title}</p>
                        {j.specsJson?.dimensionsLabel && (
                          <p className="text-xs text-muted-foreground">
                            {j.specsJson.dimensionsLabel}
                          </p>
                        )}
                        <div className="mt-1 flex items-center justify-between text-muted-foreground">
                          <span>{j.customerName || 'Walk-in client'}</span>
                          <span className="font-bold text-foreground">
                            {formatBdt(totalBill)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: DAILY WASTAGE & SELLABLE SCRAP RECOVERY */}
        {activeTab === 'SCRAP' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <form
                onSubmit={submitLogScrap}
                className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Recycle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Log Daily Metal / Workshop Wastage
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Record leftover skeleton/offcuts in kg so your sellable scrap balance stays accurate.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Scrap Material Type *</Label>
                    <Input
                      required
                      value={scrapMatType}
                      onChange={(e) => setScrapMatType(e.target.value)}
                      placeholder="e.g. MS Sheet Offcuts / SS Scrap"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Weight Leftover Today (kg) *</Label>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={scrapWeightKg}
                      onChange={(e) => setScrapWeightKg(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Also Deduct From Usable Sheet Stock? (Optional)</Label>
                    <AppSelect
                      value={scrapSourceId || 'NONE'}
                      onValueChange={(v) => setScrapSourceId(v === 'NONE' ? '' : v)}
                      options={[
                        { value: 'NONE', label: 'Do not deduct sheet stock' },
                        ...levels.map((l) => ({
                          value: l.variantId,
                          label: `${l.product.name} (${l.displayQuantityAvailable} ${l.stockUnit})`,
                        })),
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Unusable Sq.Ft. / Qty to Deduct</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={scrapDeductQty}
                      onChange={(e) => setScrapDeductQty(e.target.value)}
                      disabled={!scrapSourceId}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Note</Label>
                  <Input
                    value={scrapLogNote}
                    onChange={(e) => setScrapLogNote(e.target.value)}
                    placeholder="e.g. Leftover skeleton from today's laser jobs"
                  />
                </div>

                <Button type="submit" variant="outline" disabled={loggingScrap}>
                  <Recycle className="h-4 w-4" />
                  <span>{loggingScrap ? 'Logging...' : 'Log Wastage to Scrap Pile'}</span>
                </Button>
              </form>

              <form
                onSubmit={submitSellScrap}
                className="rounded-xl border border-border bg-card p-6 shadow-xs space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Sell Accumulated Scrap for Cash / Bank
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Posts proceeds directly into Scrap &amp; Wastage Recovery Revenue (4040).
                    </p>
                  </div>
                </div>

                {scrap && scrap.piles.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {scrap.piles.map((p) => (
                      <Badge key={p.materialType} variant="warning">
                        {p.materialType}: {p.availableKg.toFixed(1)} kg in pile
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Material Type Sold *</Label>
                    <Input
                      required
                      value={sellMatType}
                      onChange={(e) => setSellMatType(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Weight Sold (kg) *</Label>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={sellWeightKg}
                      onChange={(e) => setSellWeightKg(e.target.value)}
                      placeholder="e.g. 500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Total Cash/Bank Received (৳) *</Label>
                    <Input
                      required
                      type="number"
                      step="0.01"
                      min="1"
                      value={sellAmountBdt}
                      onChange={(e) => setSellAmountBdt(e.target.value)}
                      placeholder="e.g. 28000"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Received Into</Label>
                    <AppSelect
                      value={sellPayAcct}
                      onValueChange={setSellPayAcct}
                      options={[
                        { value: '1000', label: 'Cash in Hand' },
                        { value: '1010', label: 'Bank Account' },
                        { value: '1020', label: 'bKash / Nagad' },
                      ]}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Scrap Buyer Name (Optional)</Label>
                  <Input
                    value={sellBuyer}
                    onChange={(e) => setSellBuyer(e.target.value)}
                    placeholder="e.g. Dholaikhal Scrap Trader"
                  />
                </div>

                <Button type="submit" variant="brand" disabled={sellingScrap}>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{sellingScrap ? 'Recording Sale...' : 'Record Scrap Sale'}</span>
                </Button>
              </form>
            </div>
          </div>
        )}
      </div>

      <QuickRawMaterialSlideOver
        businessId={businessId}
        open={rawMatDrawerOpen}
        onClose={() => setRawMatDrawerOpen(false)}
        defaultPresetKey={rawMatDefaultPreset}
        onCreated={async (created) => {
          await loadAll();
          if (created.variantId) {
            setMatVariantId(created.variantId);
            if (activeTab === 'FABRICATION') {
              setJobSheetId(created.variantId);
            }
          }
        }}
      />
    </AppShell>
  );
}
