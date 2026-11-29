import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Minus,
  Package,
  Phone,
  Pill,
  Plus,
  Search,
  ShoppingBag,
  Star,
  Truck,
  Video,
  X,
} from 'lucide-react';
import { resolveAssetUrl } from '../lib/firebase';
import {
  formatPkr,
  formatTimestamp,
  lookupOrderTracker,
  placeCustomerOrder,
  submitCustomerCancellation,
  submitCustomerReview,
} from '../services/storeService';
import {
  type CartItem,
  type Medicine,
  type OrderTracker,
  type Review,
  type StoreSettings,
  VALIDATION_LIMITS,
} from '../types/store';
import { PWAInstallButton } from './PWAInstallButton';

interface StorefrontViewProps {
  settings: StoreSettings;
  medicines: Medicine[];
  medicinesLoading: boolean;
  approvedReviews: Review[];
  onOpenAdmin: () => void;
}

const HERO_IMAGE = resolveAssetUrl('src/assets/images/hero_pharmacy_store_1795959869563.jpg');

const MedicineFallbackVisual: React.FC<{ medicine: Medicine }> = ({ medicine }) => (
  <div className="w-full h-full bg-gradient-to-br from-[#EEF2EF] via-[#E5ECE8] to-[#DCE6E0] flex flex-col justify-between p-5 select-none">
    <div className="flex items-center justify-between text-[11px] font-mono text-slate-600">
      <span>Rx-{String(medicine.slotOrder).padStart(2, '0')}</span>
      <span>{medicine.packSize || 'Clinical Pack'}</span>
    </div>
    <div className="flex items-center justify-center my-2">
      <div className="w-14 h-14 rounded-2xl bg-white/80 border border-slate-200/80 flex items-center justify-center text-[#0F4C3A]">
        <Pill className="w-7 h-7" />
      </div>
    </div>
    <div className="text-left">
      <p className="text-[11px] uppercase tracking-wider text-slate-500 truncate">
        {medicine.manufacturer || 'Clinical Formulation'}
      </p>
      <p className="text-sm font-semibold text-slate-800 truncate">{medicine.name}</p>
    </div>
  </div>
);

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  settings,
  medicines,
  medicinesLoading,
  approvedReviews,
  onOpenAdmin,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedMedicine, setSelectedMedicine] = useState<Medicine | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Checkout state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [city, setCity] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [prescriptionConfirmed, setPrescriptionConfirmed] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [completedOrder, setCompletedOrder] = useState<{
    orderId: string;
    totalPkr: number;
    whatsappNote?: string;
  } | null>(null);

  // Order Tracker & Cancellation state
  const [trackOrderId, setTrackOrderId] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<OrderTracker | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState('');
  const [cancelPhone, setCancelPhone] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelActionLoading, setCancelActionLoading] = useState(false);
  const [cancelFeedback, setCancelFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Review submission state
  const [reviewMedId, setReviewMedId] = useState('');
  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewFile, setReviewFile] = useState<File | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(medicines.map((m) => m.category).filter(Boolean)));
    return ['All', ...unique];
  }, [medicines]);

  const filteredMedicines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return medicines.filter((m) => {
      const catMatch = selectedCategory === 'All' || m.category === selectedCategory;
      const textMatch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        (m.genericName || '').toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [medicines, searchTerm, selectedCategory]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalPkr = cart.reduce((sum, item) => sum + item.medicine.pricePkr * item.quantity, 0);
  const hasRxInCart = cart.some((item) => item.medicine.prescriptionRequired);
  const deliveryChargesPkr =
    cart.length === 0 || subtotalPkr >= settings.freeDeliveryThreshold
      ? 0
      : settings.deliveryCharges;
  const totalPkr = subtotalPkr + deliveryChargesPkr;

  const addToCart = (medicine: Medicine) => {
    if (!settings.storeAvailable || !medicine.available || medicine.stock <= 0) return;
    setCart((prev) => {
      const existing = prev.find((c) => c.medicine.id === medicine.id);
      if (existing) {
        return prev.map((c) =>
          c.medicine.id === medicine.id
            ? { ...c, quantity: Math.min(medicine.stock, c.quantity + 1) }
            : c
        );
      }
      return [...prev, { medicine, quantity: 1 }];
    });
    setCompletedOrder(null);
  };

  const updateCartQty = (medicineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          c.medicine.id === medicineId
            ? { ...c, quantity: Math.min(c.medicine.stock, c.quantity + delta) }
            : c
        )
        .filter((c) => c.quantity > 0)
    );
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError('');

    if (!settings.storeAvailable) {
      setOrderError(`Store is currently closed for online orders. Call ${settings.contactNumber}.`);
      return;
    }
    if (customerName.trim().length < VALIDATION_LIMITS.CUSTOMER_NAME_MIN) {
      setOrderError('Please enter your full name.');
      return;
    }
    if (customerPhone.trim().length < VALIDATION_LIMITS.PHONE_MIN) {
      setOrderError('Please enter a valid mobile number (e.g. 0312 686 5001).');
      return;
    }
    if (deliveryAddress.trim().length < VALIDATION_LIMITS.ADDRESS_MIN) {
      setOrderError('Please enter your complete delivery address.');
      return;
    }
    if (hasRxInCart && !prescriptionConfirmed) {
      setOrderError('Please confirm that you hold a valid physician prescription for Rx medicines.');
      return;
    }

    setSubmittingOrder(true);
    try {
      const res = await placeCustomerOrder(
        {
          customerName,
          customerPhone,
          deliveryAddress,
          city,
          notes,
          cart,
          prescriptionConfirmed: hasRxInCart ? prescriptionConfirmed : true,
        },
        settings
      );

      setCart([]);
      setTrackOrderId(res.orderId);
      setCompletedOrder({
        orderId: res.orderId,
        totalPkr: res.totalPkr,
        whatsappNote:
          res.whatsappResult && !res.whatsappResult.delivered
            ? `Order saved in Firestore. WhatsApp alert note: ${res.whatsappResult.error}`
            : undefined,
      });
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Failed to place order in database.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleTrackLookup = async (e?: React.FormEvent, explicitId?: string) => {
    if (e) e.preventDefault();
    const targetId = (explicitId || trackOrderId).trim().toUpperCase();
    setTrackingError('');
    setCancelFeedback(null);
    if (!targetId) {
      setTrackingError('Enter your Order ID (e.g. ORD-XXXXXX).');
      return;
    }
    setTrackingLoading(true);
    try {
      const result = await lookupOrderTracker(targetId);
      if (!result) {
        setTrackedOrder(null);
        setTrackingError(`No order found with ID ${targetId}.`);
      } else {
        setTrackedOrder(result);
      }
    } catch (err) {
      setTrackingError(err instanceof Error ? err.message : 'Could not fetch order status.');
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleCustomerCancel = async (mode: 'Cancelled' | 'Cancellation Requested') => {
    if (!trackedOrder) return;
    setCancelFeedback(null);
    if (cancelPhone.trim().length < VALIDATION_LIMITS.PHONE_MIN) {
      setCancelFeedback({
        ok: false,
        text: 'Enter the exact mobile number used when placing this order.',
      });
      return;
    }
    if (cancelReason.trim().length < VALIDATION_LIMITS.REASON_MIN) {
      setCancelFeedback({ ok: false, text: 'Please state a short reason for cancellation.' });
      return;
    }

    setCancelActionLoading(true);
    try {
      const result = await submitCustomerCancellation(
        {
          orderId: trackedOrder.orderId,
          customerPhone: cancelPhone,
          reason: cancelReason,
          mode,
        },
        settings
      );
      const updated = await lookupOrderTracker(trackedOrder.orderId);
      if (updated) setTrackedOrder(updated);
      setCancelReason('');
      setCancelFeedback({
        ok: true,
        text:
          mode === 'Cancelled'
            ? `Order ${trackedOrder.orderId} has been permanently cancelled and recorded.`
            : `Cancellation request submitted for ${trackedOrder.orderId}.`,
      });
      if (result.whatsappResult && !result.whatsappResult.delivered) {
        setCancelFeedback({
          ok: true,
          text: `Cancellation saved to Firestore. WhatsApp alert note: ${result.whatsappResult.error}`,
        });
      }
    } catch (err) {
      setCancelFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to process cancellation.',
      });
    } finally {
      setCancelActionLoading(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewFeedback(null);
    const chosenMed = medicines.find((m) => m.id === reviewMedId) || medicines[0];
    if (!chosenMed) {
      setReviewFeedback({ ok: false, text: 'No medicine selected.' });
      return;
    }
    if (reviewAuthor.trim().length < 2) {
      setReviewFeedback({ ok: false, text: 'Please enter your name.' });
      return;
    }
    if (reviewComment.trim().length < VALIDATION_LIMITS.REVIEW_COMMENT_MIN) {
      setReviewFeedback({ ok: false, text: 'Please write a brief review comment.' });
      return;
    }

    setReviewSubmitting(true);
    try {
      await submitCustomerReview({
        medicineId: chosenMed.id,
        medicineName: chosenMed.name,
        customerName: reviewAuthor,
        rating: reviewRating,
        comment: reviewComment,
        mediaFile: reviewFile,
      });
      setReviewAuthor('');
      setReviewComment('');
      setReviewFile(null);
      setReviewRating(5);
      setReviewFeedback({
        ok: true,
        text: 'Thank you! Your review has been saved to Cloud Firestore and sent to the pharmacist for approval.',
      });
    } catch (err) {
      setReviewFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to submit review.',
      });
    } finally {
      setReviewSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FAFAF8]/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            {settings.logoUrl ? (
              <img
                src={resolveAssetUrl(settings.logoUrl)}
                alt={settings.storeName}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-md object-cover border border-slate-200"
              />
            ) : null}
            <span>{settings.storeName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#medicines"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Medicines
            </a>
            <a
              href="#track-order"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Track Order
            </a>
            <a
              href="#reviews"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Reviews
            </a>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin Panel
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-sm font-medium hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">Cart ({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-12 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-3">
                <span>Licensed Clinical Dispensary</span>
                <span aria-hidden="true">·</span>
                <span>{settings.storeAvailable ? 'Accepting Online Orders' : 'Temporarily Closed'}</span>
                <span aria-hidden="true">·</span>
                <span>Currency: {settings.currency}</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] max-w-xl [text-wrap:balance]">
                Authentic medicines, dispensed with clinical care.
              </h1>

              <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
                Order verified pharmaceutical treatments directly from{' '}
                <strong className="font-semibold text-slate-900">{settings.storeName}</strong>.
                Transparent PKR pricing, real-time order tracking, and direct pharmacist support.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <a
                  href="#medicines"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#0F4C3A] text-white text-sm font-medium hover:bg-[#0B3A2C] transition-colors min-h-[44px]"
                >
                  Browse Medicines
                  <ChevronRight className="w-4 h-4" />
                </a>
                <a
                  href="#track-order"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors min-h-[44px]"
                >
                  Track or Cancel Order
                </a>
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="md:hidden inline-flex items-center gap-2 px-4 py-3 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium min-h-[44px]"
                >
                  Admin
                </button>
              </div>

              <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div>
                  <p className="text-xs text-slate-500">Pharmacy Helpline</p>
                  <p className="mt-1 text-base font-semibold text-slate-900 font-mono tabular-nums">
                    {settings.contactNumber}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Standard Delivery</p>
                  <p className="mt-1 text-base font-semibold text-slate-900 tabular-nums">
                    {formatPkr(settings.deliveryCharges)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Free Delivery Above</p>
                  <p className="mt-1 text-base font-semibold text-slate-900 tabular-nums">
                    {formatPkr(settings.freeDeliveryThreshold)}
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={HERO_IMAGE}
                  alt="Dr. Samiullah Khan clinical pharmacy dispensary"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Medicine Catalog Section */}
        <section id="medicines" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-slate-200/80">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Medicine Catalog
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Live inventory synchronized with Cloud Firestore · All prices in Pakistani Rupees (PKR)
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search medicine or salt..."
                  className="w-full sm:w-64 pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                />
              </div>
            </div>
          </div>

          {/* Category filter segmented bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-3 mb-6">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors min-h-[40px] ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {medicinesLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3, 4, 5, 6].map((idx) => (
                <div
                  key={idx}
                  className="h-96 rounded-2xl border border-slate-200 bg-white animate-pulse"
                />
              ))}
            </div>
          ) : filteredMedicines.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <Pill className="w-8 h-8 text-slate-400 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-900">
                {medicines.length === 0
                  ? 'Catalog Awaiting Administrator Initialization'
                  : 'No matching medicines found'}
              </h3>
              <p className="mt-1 text-sm text-slate-600 max-w-md mx-auto">
                {medicines.length === 0
                  ? 'Sign in to the Admin Panel to initialize the 10 starter medicines in Cloud Firestore or add new products.'
                  : 'Try adjusting your search query or category filter.'}
              </p>
              {medicines.length === 0 && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-medium"
                >
                  Open Admin Setup
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredMedicines.map((med) => {
                const isOrderable = settings.storeAvailable && med.available && med.stock > 0;
                return (
                  <article
                    key={med.id}
                    className="group bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedMedicine(med)}
                      className="aspect-[4/3] w-full bg-[#F3F4F1] overflow-hidden text-left cursor-pointer"
                    >
                      {med.imageUrl ? (
                        <img
                          src={resolveAssetUrl(med.imageUrl)}
                          alt={med.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <MedicineFallbackVisual medicine={med} />
                      )}
                    </button>

                    <div className="p-5 flex-1 flex flex-col">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>{med.category}</span>
                        {med.prescriptionRequired && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">Rx Required</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {!med.available || med.stock <= 0 ? 'Unavailable' : `${med.stock} in stock`}
                        </span>
                      </div>

                      <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                        <button
                          type="button"
                          onClick={() => setSelectedMedicine(med)}
                          className="text-left hover:text-[#0F4C3A] transition-colors"
                        >
                          {med.name}
                        </button>
                      </h3>

                      {med.genericName && (
                        <p className="text-xs text-slate-500 mt-0.5">{med.genericName}</p>
                      )}

                      <p className="mt-2.5 text-sm text-slate-600 line-clamp-2 flex-1">
                        {med.description}
                      </p>

                      <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                        <div>
                          <span className="text-base font-bold text-slate-900 tabular-nums">
                            {formatPkr(med.pricePkr)}
                          </span>
                          {med.packSize && (
                            <p className="text-[11px] text-slate-500">{med.packSize}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!isOrderable}
                          onClick={() => addToCart(med)}
                          className="px-4 py-2 rounded-lg text-xs font-semibold transition-colors min-h-[44px] whitespace-nowrap shrink-0 disabled:bg-slate-100 disabled:text-slate-400 bg-[#0F4C3A] text-white hover:bg-[#0B3A2C]"
                        >
                          {isOrderable ? 'Add to Cart' : 'Unavailable'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Order Tracking & Cancellation Section */}
        <section id="track-order" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-slate-200/80">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Track or Cancel Your Order
              </h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Enter your Order ID (such as <span className="font-mono">ORD-XXXXXX</span>) to check
                live fulfillment progress from Cloud Firestore or cancel before dispatch.
              </p>

              <div className="mt-5 p-4 rounded-xl bg-white border border-slate-200">
                <p className="text-xs font-semibold text-slate-900">Cancellation Policy</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {settings.cancellationPolicy}
                </p>
                <p className="mt-2.5 text-xs text-slate-800 font-medium">
                  Store Helpline: <span className="font-mono">{settings.contactNumber}</span>
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6">
              <form onSubmit={(e) => handleTrackLookup(e)} className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={trackOrderId}
                  onChange={(e) => setTrackOrderId(e.target.value.toUpperCase())}
                  placeholder="Enter Order ID (e.g. ORD-AB12CD)"
                  className="flex-1 px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                />
                <button
                  type="submit"
                  disabled={trackingLoading}
                  className="px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
                >
                  {trackingLoading ? 'Checking...' : 'Check Order'}
                </button>
              </form>

              {trackingError && (
                <div className="mt-4 flex items-start gap-2 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{trackingError}</span>
                </div>
              )}

              {trackedOrder && (
                <div className="mt-6 pt-6 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500">Order Reference</p>
                      <p className="text-lg font-bold font-mono text-slate-900">
                        {trackedOrder.orderId}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Current Status</p>
                      <p className="text-sm font-semibold text-[#0F4C3A]">{trackedOrder.status}</p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                    <div>
                      <p className="text-xs text-slate-500">Items</p>
                      <p className="font-medium text-slate-800">{trackedOrder.medicineSummary}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Quantity & Total</p>
                      <p className="font-medium text-slate-800 tabular-nums">
                        {trackedOrder.totalQuantity} items · {formatPkr(trackedOrder.totalPkr)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Last Updated</p>
                      <p className="font-medium text-slate-800">
                        {formatTimestamp(trackedOrder.updatedAt)}
                      </p>
                    </div>
                  </div>

                  {['New Order', 'Confirmed', 'Processing'].includes(trackedOrder.status) && (
                    <div className="mt-6 pt-5 border-t border-slate-100">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Need to Cancel This Order?
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Verify the mobile number used at checkout to cancel or request cancellation.
                      </p>

                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="tel"
                          value={cancelPhone}
                          onChange={(e) => setCancelPhone(e.target.value)}
                          placeholder="Mobile number used in order"
                          className="px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                        />
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Reason for cancellation"
                          className="px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
                        />
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          disabled={cancelActionLoading}
                          onClick={() => handleCustomerCancel('Cancelled')}
                          className="px-4 py-2 rounded-lg bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800 transition-colors min-h-[44px]"
                        >
                          {cancelActionLoading ? 'Submitting...' : 'Cancel Order Now'}
                        </button>
                        <button
                          type="button"
                          disabled={cancelActionLoading}
                          onClick={() => handleCustomerCancel('Cancellation Requested')}
                          className="px-4 py-2 rounded-lg border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors min-h-[44px]"
                        >
                          Request Cancellation
                        </button>
                      </div>
                    </div>
                  )}

                  {cancelFeedback && (
                    <div
                      className={`mt-4 p-3 rounded-lg text-sm flex items-start gap-2 ${
                        cancelFeedback.ok
                          ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border border-rose-200 text-rose-800'
                      }`}
                    >
                      {cancelFeedback.ok ? (
                        <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                      )}
                      <span>{cancelFeedback.text}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Customer Reviews Section */}
        <section id="reviews" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-slate-200/80">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Verified Patient Reviews
              </h2>
              <p className="mt-1 text-sm text-slate-600 mb-6">
                Pharmacist-moderated feedback, photos, and videos from customers.
              </p>

              {approvedReviews.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                  No approved reviews yet. Submit your feedback using the form to share your
                  experience.
                </div>
              ) : (
                <div className="space-y-4">
                  {approvedReviews.map((rev) => (
                    <article
                      key={rev.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{rev.customerName}</p>
                          <p className="text-xs text-slate-500">
                            {rev.medicineName} · {formatTimestamp(rev.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 text-amber-600">
                          {Array.from({ length: rev.rating }).map((_, idx) => (
                            <Star key={idx} className="w-4 h-4 fill-current" />
                          ))}
                        </div>
                      </div>

                      <p className="mt-3 text-sm text-slate-700 leading-relaxed">{rev.comment}</p>

                      {rev.mediaUrl && rev.mediaType === 'image' && (
                        <div className="mt-3 max-w-xs rounded-xl overflow-hidden border border-slate-200">
                          <img
                            src={rev.mediaUrl}
                            alt={`Review by ${rev.customerName}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-44 object-cover"
                          />
                        </div>
                      )}

                      {rev.mediaUrl && rev.mediaType === 'video' && (
                        <div className="mt-3 max-w-sm rounded-xl overflow-hidden border border-slate-200 bg-black">
                          <video src={rev.mediaUrl} controls className="w-full max-h-56" />
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <h3 className="text-lg font-bold text-slate-900">Write a Review</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Attach an optional photo or video. Reviews appear publicly after pharmacist approval.
                </p>

                <form onSubmit={handleSubmitReview} className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Medicine
                    </label>
                    <select
                      value={reviewMedId || medicines[0]?.id || ''}
                      onChange={(e) => setReviewMedId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      {medicines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Your Name
                      </label>
                      <input
                        type="text"
                        required
                        value={reviewAuthor}
                        onChange={(e) => setReviewAuthor(e.target.value)}
                        placeholder="e.g. Tariq Mahmood"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Rating
                      </label>
                      <select
                        value={reviewRating}
                        onChange={(e) => setReviewRating(Number(e.target.value))}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm"
                      >
                        <option value={5}>5 Stars — Excellent</option>
                        <option value={4}>4 Stars — Good</option>
                        <option value={3}>3 Stars — Average</option>
                        <option value={2}>2 Stars — Poor</option>
                        <option value={1}>1 Star — Very Poor</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Your Experience
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share delivery experience, packaging quality, or pharmacist guidance..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Photo or Video (Optional, Firebase Storage)
                    </label>
                    <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-slate-300 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer min-h-[44px]">
                      {reviewFile ? (
                        <>
                          {reviewFile.type.startsWith('video/') ? (
                            <Video className="w-4 h-4 text-[#0F4C3A]" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-[#0F4C3A]" />
                          )}
                          <span className="truncate max-w-[220px] font-medium text-slate-900">
                            {reviewFile.name}
                          </span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="w-4 h-4" />
                          <span>Upload review photo or video</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*,video/*"
                        className="hidden"
                        onChange={(e) => setReviewFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </div>

                  {reviewFeedback && (
                    <div
                      className={`p-3 rounded-lg text-xs ${
                        reviewFeedback.ok
                          ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border border-rose-200 text-rose-800'
                      }`}
                    >
                      {reviewFeedback.text}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={reviewSubmitting || medicines.length === 0}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:opacity-50 min-h-[44px]"
                  >
                    {reviewSubmitting ? 'Submitting Review...' : 'Submit Review'}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900">{settings.storeName}</p>
            <p className="text-xs text-slate-600 mt-1">
              Customer Helpline: <span className="font-mono font-medium text-slate-900">{settings.contactNumber}</span> · Currency: {settings.currency}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenAdmin}
              className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
            >
              Administrator Login
            </button>
          </div>
        </div>
      </footer>

      {/* Medicine Details Modal */}
      {selectedMedicine && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white">
              <h3 className="text-lg font-bold text-slate-900 truncate pr-4">
                {selectedMedicine.name}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedMedicine(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label="Close details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              <div className="aspect-[16/9] rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
                {selectedMedicine.imageUrl ? (
                  <img
                    src={resolveAssetUrl(selectedMedicine.imageUrl)}
                    alt={selectedMedicine.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <MedicineFallbackVisual medicine={selectedMedicine} />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">
                    {selectedMedicine.category} · {selectedMedicine.packSize || 'Standard Pack'}
                  </p>
                  {selectedMedicine.genericName && (
                    <p className="text-sm font-medium text-slate-700 mt-0.5">
                      {selectedMedicine.genericName}
                    </p>
                  )}
                </div>
                <p className="text-2xl font-bold text-slate-900 tabular-nums">
                  {formatPkr(selectedMedicine.pricePkr)}
                </p>
              </div>

              <p className="text-sm text-slate-700 leading-relaxed">
                {selectedMedicine.description}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-sm">
                <div>
                  <p className="text-xs font-semibold text-slate-900">Dosage & Usage</p>
                  <p className="text-xs text-slate-600 mt-1">
                    {selectedMedicine.dosage || 'Use as directed by a licensed physician.'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900">Warnings & Prescription</p>
                  <p className="text-xs text-slate-600 mt-1">
                    {selectedMedicine.prescriptionRequired
                      ? 'Prescription Required. '
                      : 'Over-the-counter formulation. '}
                    {selectedMedicine.warnings || 'Store in a cool, dry place below 25°C.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={
                  !settings.storeAvailable ||
                  !selectedMedicine.available ||
                  selectedMedicine.stock <= 0
                }
                onClick={() => {
                  addToCart(selectedMedicine);
                  setSelectedMedicine(null);
                  setCartOpen(true);
                }}
                className="w-full py-3 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:bg-slate-200 disabled:text-slate-500 min-h-[48px]"
              >
                Add to Cart · {formatPkr(selectedMedicine.pricePkr)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart & Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
          <div className="w-full max-w-md bg-white h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[#0F4C3A]" />
                <h3 className="text-base font-bold text-slate-900">Your Medicine Order</h3>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label="Close cart"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {completedOrder ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <h4 className="text-base font-bold">Order Saved in Cloud Firestore</h4>
                  </div>
                  <p className="text-sm text-slate-700">
                    Order ID:{' '}
                    <strong className="font-mono text-slate-900">{completedOrder.orderId}</strong>
                  </p>
                  <p className="text-sm text-slate-700 tabular-nums">
                    Total Payable (Cash on Delivery):{' '}
                    <strong>{formatPkr(completedOrder.totalPkr)}</strong>
                  </p>
                  {completedOrder.whatsappNote && (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                      {completedOrder.whatsappNote}
                    </p>
                  )}
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCartOpen(false);
                        handleTrackLookup(undefined, completedOrder.orderId);
                        document.getElementById('track-order')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold min-h-[40px]"
                    >
                      Track This Order
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompletedOrder(null)}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold min-h-[40px]"
                    >
                      Continue Shopping
                    </button>
                  </div>
                </div>
              ) : cart.length === 0 ? (
                <div className="py-16 text-center text-slate-500">
                  <Package className="w-10 h-10 mx-auto mb-3 text-slate-300" />
                  <p className="text-sm font-medium text-slate-700">Your cart is empty</p>
                  <p className="text-xs mt-1">Select medicines from the catalog to order.</p>
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {cart.map((item) => (
                      <div
                        key={item.medicine.id}
                        className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {item.medicine.name}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatPkr(item.medicine.pricePkr)} each
                            {item.medicine.prescriptionRequired ? ' · Rx Required' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.medicine.id, -1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-50"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-sm font-semibold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.medicine.id, 1)}
                            className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-50"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="bg-slate-50 rounded-xl p-4 space-y-1.5 text-sm">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="tabular-nums">{formatPkr(subtotalPkr)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Truck className="w-3.5 h-3.5" /> Delivery Charges
                      </span>
                      <span className="tabular-nums">
                        {deliveryChargesPkr === 0 ? 'Free' : formatPkr(deliveryChargesPkr)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-200">
                      <span>Total Payable (COD)</span>
                      <span className="tabular-nums">{formatPkr(totalPkr)}</span>
                    </div>
                  </div>

                  <form id="checkout-form" onSubmit={handleCheckout} className="space-y-3">
                    <h4 className="text-sm font-bold text-slate-900">Delivery Details</h4>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Full Name"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Mobile (e.g. 0312 686 5001)"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                      />
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <textarea
                      rows={2}
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Complete House / Street / Sector Delivery Address"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    />
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Delivery instructions (optional)"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
                    />

                    {hasRxInCart && (
                      <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={prescriptionConfirmed}
                          onChange={(e) => setPrescriptionConfirmed(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          <FileText className="w-3.5 h-3.5 inline mr-1" />
                          I confirm I have a valid doctor&apos;s prescription for the Rx medicine(s)
                          in this order.
                        </span>
                      </label>
                    )}

                    {orderError && (
                      <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                        {orderError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submittingOrder}
                      className="w-full py-3 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0B3A2C] disabled:opacity-50 min-h-[48px]"
                    >
                      {submittingOrder
                        ? 'Saving Order to Cloud Firestore...'
                        : `Confirm Order · ${formatPkr(totalPkr)}`}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
