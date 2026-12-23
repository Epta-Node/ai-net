import { useEffect, useMemo, useState } from "react";
import { useTranslation, Trans } from "react-i18next";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  TransactionBuilder,
  Operation,
  Asset,
  BASE_FEE,
  Networks,
  Memo,
  Horizon,
  Transaction,
} from "@stellar/stellar-sdk";
import { useWallet } from "../../context/WalletContext";
import { useToast } from "../../context/ToastContext";
import { useWalletBalance } from "../../hooks/useWalletBalance";
import { FreighterService } from "../../services/freighterService";
import {
  walletTransferSchemaWithBalance,
  type WalletTransferValues,
} from "../../schemas/wallet";
import { FormError } from "../common/FormError";
import styles from "./SendXLMForm.module.css";
import { formatXlm } from "../../utils/format";

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const TRANSACTION_FEE_XLM = Number(BASE_FEE) / 10_000_000;

interface ConfirmationData {
  destination: string;
  amount: string;
  memo: string;
  memoType: "text" | "id";
}

export function SendXLMForm() {
  const { t, i18n } = useTranslation();
  const { publicKey, keypair, connected, connectionMethod } = useWallet();
  const { balance } = useWalletBalance(publicKey);
  const { showToast } = useToast();

  const [confirmation, setConfirmation] = useState<ConfirmationData | null>(
    null,
  );
  const confirmRef = useFocusTrap<HTMLDivElement>(confirmation !== null);
  const [submitting, setSubmitting] = useState(false);
  const [successTx, setSuccessTx] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [memoType, setMemoType] = useState<"text" | "id">("text");
  const [estimatedFee, setEstimatedFee] = useState(TRANSACTION_FEE_XLM);

  // Extend the base schema with a balance check that depends on the live
  // wallet balance, so it stays fresh whenever the account changes.
  const schemaWithBalance = useMemo(
    () =>
      walletTransferSchemaWithBalance(
        Number.parseFloat(balance),
        t("validation.insufficientBalance", {
          defaultValue: "Amount exceeds available balance",
        }),
      ),
    [balance, t],
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
    watch,
  } = useForm<WalletTransferValues>({
    mode: "onBlur",
    reValidateMode: "onBlur",
    resolver: zodResolver(schemaWithBalance),
    defaultValues: {
      destination: "",
      amount: 0,
      memo: "",
      memoType: "text",
    },
  });
  const watchedAmount = watch("amount");

  const handleSendClick = (data: WalletTransferValues) => {
    setConfirmation({
      destination: data.destination.trim(),
      amount: data.amount.toString(),
      memo: data.memo?.trim() ?? "",
      memoType: data.memoType,
    });
  };

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        const server = new Horizon.Server(HORIZON_URL);
        const baseFee = await server.fetchBaseFee();
        setEstimatedFee(Number(baseFee) / 10_000_000);
      } catch {
        setEstimatedFee(TRANSACTION_FEE_XLM);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [balance, watchedAmount]);

  const handleCancelConfirm = () => {
    setConfirmation(null);
  };

  const buildTransaction = async (): Promise<Transaction> => {
    const server = new Horizon.Server(HORIZON_URL);
    const account = await server.loadAccount(publicKey!);

    let txBuilder = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    }).addOperation(
      Operation.payment({
        destination: confirmation!.destination,
        asset: Asset.native(),
        amount: confirmation!.amount.toString(),
      }),
    );

    if (confirmation!.memo) {
      const memoText = confirmation!.memo;
      txBuilder = txBuilder.addMemo(confirmation!.memoType === "id" ? Memo.id(memoText) : Memo.text(memoText));
    }

    return txBuilder.setTimeout(30).build();
  };

  const handleConfirm = async () => {
    if (!confirmation) return;

    if (connectionMethod === "freighter") {
      if (!publicKey) return;
    } else {
      if (!keypair) return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const transaction = await buildTransaction();

      let signedXdr: string;
      if (connectionMethod === "freighter") {
        // The secret key stays inside Freighter: the extension signs and hands
        // back the signed envelope. No local Keypair exists on this path (#1020).
        signedXdr = await FreighterService.sign(
          transaction.toEnvelope().toXDR("base64"),
          publicKey!,
        );
      } else {
        transaction.sign(keypair!);
        signedXdr = transaction.toEnvelope().toXDR("base64");
      }

      const submitRes = await fetch(`${HORIZON_URL}/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ tx: signedXdr }),
      });

      const submitData = await submitRes.json();

      if (!submitRes.ok) {
        throw new Error(
          submitData.extras?.result_codes?.transaction ||
            t("wallet.send.submitFailed", { defaultValue: "Submit failed" }),
        );
      }

      setSuccessTx(submitData.hash);
      reset();
      setConfirmation(null);

      // — Toast with undo: allows user to dismiss success state within 8s
      showToast(
        t("wallet.send.success") || "Payment sent successfully!",
        "success",
        {
          duration: 8000,
          action: {
            label: t("common.undo") || "Undo",
            onClick: () => {
              setSuccessTx(null);
              showToast(
                "Payment undone — funds not moved (demo)",
                "info",
                4000,
              );
            },
          },
        },
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t("wallet.send.failedToSend", {
              defaultValue: "Failed to send payment",
            });
      setSubmitError(message);
      showToast(message, "error", {
        duration: 7000,
        action: {
          label: t("common.retry") || "Retry",
          onClick: () => {
            setSubmitError(null);
            handleConfirm();
          },
        },
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!connected) {
    return (
      <div className={styles.container}>
        <p className={styles.disconnected}>
          {t("wallet.send.disconnected", {
            defaultValue: "Connect your wallet to send XLM",
          })}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <h3 className={styles.heading}>
        {t("wallet.send.heading", { defaultValue: "Send XLM" })}
      </h3>

      <form onSubmit={handleSubmit(handleSendClick)} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="send-destination">
            {t("wallet.send.destinationLabel")}
          </label>
          <input
            id="send-destination"
            className={`${styles.input} ${errors.destination ? styles.inputError : ""}`}
            type="text"
            placeholder="GABCD...1234"
            disabled={Boolean(successTx) || submitting}
            aria-invalid={Boolean(errors.destination)}
            aria-describedby={errors.destination ? "destination-error" : undefined}
            {...register("destination")}
          />
          <FormError id="destination-error" message={errors.destination?.message} className={styles.error} />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="send-amount">
            {t("wallet.send.amountLabel")}
          </label>
          <input
            id="send-amount"
            className={`${styles.input} ${errors.amount ? styles.inputError : ""}`}
            type="number"
            step="0.0000001"
            min="0"
            placeholder="0.0"
            disabled={Boolean(successTx) || submitting}
            aria-invalid={Boolean(errors.amount)}
            aria-describedby={errors.amount ? "amount-balance amount-error" : "amount-balance"}
            {...register("amount", { valueAsNumber: true })}
          />
          <p id="amount-balance" className={styles.helper}>
            {t("wallet.send.availableBalance", {
              balance: formatXlm(parseFloat(balance) || 0, i18n.language),
            })}
          </p>
          <FormError id="amount-error" message={errors.amount?.message} className={styles.error} />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="send-memo">
            {t("wallet.send.memoLabel")}
          </label>
          <input
            id="send-memo"
            className={`${styles.input} ${errors.memo ? styles.inputError : ""}`}
            type="text"
            placeholder={t("wallet.send.memoPlaceholder")}
            maxLength={28}
            disabled={Boolean(successTx) || submitting}
            aria-invalid={Boolean(errors.memo)}
            aria-describedby={errors.memo ? "memo-error" : undefined}
            {...register("memo")}
          />
          <FormError id="memo-error" message={errors.memo?.message} className={styles.error} />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="send-memo-type">Memo type</label>
          <select id="send-memo-type" className={styles.input} value={memoType} onChange={(event) => setMemoType(event.target.value as "text" | "id")}>
            <option value="text">Text</option>
            <option value="id">ID (digits only)</option>
          </select>
          <input type="hidden" {...register("memoType")} value={memoType} readOnly />
        </div>

        <p className={styles.helper} role="status">
          Estimated fee: {formatXlm(estimatedFee, i18n.language)} XLM · Balance after send: {formatXlm(Math.max(0, (parseFloat(balance) || 0) - (Number(watchedAmount) || 0) - estimatedFee), i18n.language)} XLM
        </p>

        <button
          id="btn-send-xlm"
          type="submit"
          className={styles.sendButton}
          disabled={submitting || Boolean(successTx)}
          // Offline (#1023): aria-disabled keeps the tooltip reachable, and the
          // click (also fired by implicit Enter submission) is cancelled.
          aria-disabled={!online || undefined}
          title={!online ? t(OFFLINE_UNAVAILABLE_KEY) : undefined}
          onClick={(e) => {
            if (!online) e.preventDefault();
          }}
        >
          {submitting ? t("wallet.send.sending") : t("wallet.send.send")}
        </button>
      </form>

      {submitError && (
        <p className={styles.error} role="alert" style={{ marginTop: 12 }}>
          {submitError}
        </p>
      )}

      {successTx && (
        <div className={styles.successMessage} role="status">
          <p>
            {t("wallet.send.success", {
              defaultValue: "Transaction sent successfully!",
            })}
          </p>
          <p className={styles.txHash}>
            <Trans
              i18nKey="wallet.send.txHash"
              values={{ hash: successTx }}
              components={[<code key="hash" />]}
            />
          </p>
          <button
            className={styles.dismissButton}
            onClick={() => setSuccessTx(null)}
          >
            {t("common.dismiss")}
          </button>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmation && (
        <div className={styles.overlay} onClick={handleCancelConfirm}>
          <div
            ref={confirmRef}
            className={styles.modal}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
          >
            <h3 id="confirm-title" className={styles.modalTitle}>
              {t("wallet.send.confirmTitle", {
                defaultValue: "Confirm Payment",
              })}
            </h3>
            <div className={styles.modalBody}>
              <div className={styles.confirmRow}>
                <span className={styles.confirmLabel}>
                  {t("wallet.send.to", { defaultValue: "To" })}
                </span>
                <span className={styles.confirmValue}>
                  {confirmation.destination}
                </span>
              </div>
              <div className={styles.confirmRow}>
                <span className={styles.confirmLabel}>
                  {t("wallet.send.amount", { defaultValue: "Amount" })}
                </span>
                <span className={styles.confirmValue}>
                  {confirmation.amount} XLM
                </span>
              </div>
              <div className={styles.confirmRow}>
                <span className={styles.confirmLabel}>
                  {t("wallet.send.fee", { defaultValue: "Network fee" })}
                </span>
                <span className={styles.confirmValue}>
                  {formatXlm(estimatedFee, i18n.language)} XLM
                </span>
              </div>
              {confirmation.memo && (
                <div className={styles.confirmRow}>
                  <span className={styles.confirmLabel}>
                    {t("wallet.send.memo", { defaultValue: "Memo" })}
                  </span>
                  <span className={styles.confirmValue}>
                    {confirmation.memo}
                  </span>
                </div>
              )}
            </div>
            <div className={styles.modalActions}>
              <button
                id="btn-cancel-payment"
                type="button"
                className={styles.cancelButton}
                onClick={handleCancelConfirm}
                disabled={submitting}
              >
                {t("common.cancel", { defaultValue: "Cancel" })}
              </button>
              <button
                id="btn-confirm-payment"
                type="button"
                className={styles.confirmButton}
                onClick={handleConfirm}
                disabled={submitting}
              >
                {submitting
                  ? connectionMethod === "freighter"
                    ? t("wallet.send.signingFreighter", {
                        defaultValue: "Signing with Freighter...",
                      })
                    : t("wallet.send.signingSending", {
                        defaultValue: "Sending...",
                      })
                  : t("wallet.send.confirmSend", {
                      defaultValue: "Confirm & Send",
                    })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
