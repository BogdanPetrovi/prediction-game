interface SubmitProps {
  handleSubmit: () => void,
  isDisabled: boolean
}

const Submit = ({ handleSubmit, isDisabled }: SubmitProps) => {
  return (
    <button
      onClick={handleSubmit}
      disabled={isDisabled}
      className="bg-secondary hover:brightness-125 active:brightness-150
              w-full max-w-96 h-12 rounded-3xl font-bold text-3xl
              enabled:sticky bottom-4 z-10
              cursor-pointer shadow-lg shadow-black/40
              hover:scale-[1.02] active:scale-[0.97] duration-300
              disabled:brightness-65 disabled:cursor-not-allowed disabled:hover:scale-100"
    >
      Potvrdi
    </button>
  )
}

export default Submit