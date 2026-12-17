import { useMemo, useState } from "react";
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
import styles from "./SendXLMForm.module.css";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useOnlineStatus, OFFLINE_UNAVAILABLE_KEY } from "../../hooks/useOnlineStatus";

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const TRANSACTION_FEE_XLM = (Number(BASE_FEE) / 10_000_000).toFixed(7);

interface ConfirmationData {
  destination: string;
  amount: string;
  memo: string;
}

export function SendXLMForm() {
  const { t } = useTranslation();
  const online = useOnlineStatus();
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
  } = useForm<WalletTransferValues>({
    mode: "onBlur",
    reValidateMode: "onBlur",
    resolver: zodResolver(schemaWithBalance),
    defaultValues: {
      destination: "",
      amount: 0,
      memo: "",
    },
  });

  const handleSendClick = (data: WalletTransferValues) => {
    setConfirmation({
      destination: data.destination.trim(),
      amount: data.amount.toString(),
      memo: data.memo?.trim() ?? "",
    });
  };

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
      txBuilder = txBuilder.addMemo(Memo.text(memoText.substring(0, 28)));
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
            aria-describedby="destination-error"
            {...register("destination")}
          />
          <p
            id="destination-error"
            className={styles.error}
            role={errors.destination ? "alert" : undefined}
            aria-live="polite"
          >
            {errors.destination?.message}
          </p>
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
            aria-describedby="amount-balance amount-error"
            {...register("amount", { valueAsNumber: true })}
          />
          <p id="amount-balance" className={styles.helper}>
            {t("wallet.send.availableBalance", {
              balance: parseFloat(balance).toFixed(7),
            })}
          </p>
          <p
            id="amount-error"
            className={styles.error}
            role={errors.amount ? "alert" : undefined}
            aria-live="polite"
          >
            {errors.amount?.message}
          </p>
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
            aria-describedby="memo-error"
            {...register("memo")}
          />
          <p
            id="memo-error"
            className={styles.error}
            role={errors.memo ? "alert" : undefined}
            aria-live="polite"
          >
            {errors.memo?.message}
          </p>
        </div>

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
                  {TRANSACTION_FEE_XLM} XLM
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
